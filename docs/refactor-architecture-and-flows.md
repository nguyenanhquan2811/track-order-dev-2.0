# Kiến trúc sau refactor và các luồng hoạt động chính

> Cập nhật: 2026-08-17  
> Baseline để so sánh: commit `a9f944f` được các tài liệu audit trong `docs/` sử dụng  
> Trạng thái: refactor source code đã hoàn tất; migration đã được tạo nhưng **chưa được áp vào database**

## 1. Kết luận

Lần refactor này chuyển ứng dụng từ các action/query lớn, trộn UI, phân quyền, nghiệp vụ và hạ tầng sang một modular monolith có chiều phụ thuộc rõ:

```text
Next.js app / UI
        ↓
Public module adapter (actions.ts, queries.ts)
        ↓
Application command / query
        ↓
Domain rule + authorization policy
        ↓
Infrastructure (Prisma, Supabase, Auth, Realtime)
```

Kết quả chính:

- Quyền và row visibility được kiểm tra từ actor mới đọc trong database, không tin permission cũ trong JWT.
- Mỗi mutation order là một intent riêng, có validation, transaction và optimistic concurrency.
- List/detail/dashboard dùng chung visibility và soft-delete policy.
- Upload chuyển sang browser → signed Supabase URL → finalize, server không còn nhận buffer ảnh lớn.
- Public tracking dùng opaque token có thể thu hồi, ảnh signed URL và rate limit dùng chung giữa nhiều instance.
- Notification có một client source of truth; realtime chỉ phát sau khi transaction đã commit.
- UI không còn import application internals; shared không import ngược app.
- ESLint, boundary/cycle check, type-check, schema validation, test và production build đã trở thành quality gate.

## 2. Cấu trúc cũ, cấu trúc mới và lý do đổi

| Khu vực | Trước refactor | Sau refactor | Lý do |
|---|---|---|---|
| Authorization | Nhiều nơi đọc permission từ session/JWT và tự dựng filter | `modules/authz` cung cấp Actor, guard, row policy và command policy | Permission/role có thể bị đổi sau khi JWT được phát; cần fail-closed và một nguồn rule thống nhất |
| Order mutation | Một action có thể đổi status, payment, giao hàng và shipper | Một command cho mỗi intent: create, transition, payment, delivery info, assign driver, basic info, delete | Mỗi intent có permission và invariant khác nhau; tách ra giúp tránh bypass và transaction dễ kiểm soát |
| Concurrent update | Update theo `id`, request sau có thể ghi đè request trước | `Order.version`, conditional update và `VersionConflictError` | Ngăn lost update khi hai người thao tác cùng đơn |
| Order read | Filter/scope/pagination không đồng nhất; có filter sau `take` | Query application dùng chung visibility, soft delete và cursor `(createdAt, id)` | Kết quả đúng, không bỏ sót/trùng trang và không rò dữ liệu giữa role |
| Dashboard | Nhiều count query tuần tự | Một aggregate query và một recent-orders query | Giảm round-trip DB và thời gian render |
| State machine | Rule trộn cùng label, màu và permission UI | Pure order/payment state machine trong `orders/domain` | Có thể test rule độc lập với React, Prisma và auth |
| Create + proof | Có thể tạo trạng thái chờ duyệt trước khi ảnh upload thành công | Tạo draft idempotent, upload trực tiếp, finalize rồi mới chuyển `AWAIT_APPROVAL` | Không tạo business state nói rằng đã có chứng từ khi storage chưa có ảnh |
| Upload | Browser → Server Action buffer → Supabase; lưu public URL | Browser → signed upload URL → Supabase; finalize exact storage key | Giảm RAM/bandwidth server, ràng buộc path với actor/order/photo type và giữ bucket private |
| Tracking | AES token chứa order code, khó revoke; expiry dựa `updatedAt` | Random opaque token, DB chỉ lưu hash, có `revokedAt`, expiry theo `deliveredAt` | Link không lộ dữ liệu, thu hồi độc lập và không bị kéo dài bởi update không liên quan |
| Rate limit | In-memory theo từng process | PostgreSQL atomic bucket cho public tracking | Nhiều instance vẫn dùng chung giới hạn |
| Notification | Navbar, page và toast giữ state riêng | `NotificationContext` hydrate từ SSR và là source of truth | Tránh badge/list/toast lệch trạng thái |
| Realtime | Mutation phụ thuộc trực tiếp vào broadcast | Ghi notification trong transaction, publish realtime sau commit | Realtime lỗi không rollback business transaction; inbox vẫn là nguồn phục hồi |
| Delete/audit | Hard delete/cascade có thể mất lịch sử | Soft delete; log FK nullable và `ON DELETE SET NULL` | Ẩn order khỏi runtime nhưng giữ audit; chuẩn bị cho retention job sau này |
| User admin | Một file action đa mục đích | Command create/edit/assign/reset/toggle/delete riêng | Permission rõ hơn và thêm self/last-admin protections |
| Layer boundary | Route/shared có thể import sâu hoặc import ngược | ESLint rule + `scripts/check-boundaries.mjs` | Chặn tái tạo dependency cycle và god module |

## 3. Cấu trúc thư mục mới đang được sử dụng

```text
track_order_status_app/
├── docs/
│   └── refactor-architecture-and-flows.md
├── prisma/
│   ├── migrations/
│   │   └── 20260817120000_complete_order_refactor/
│   │       └── migration.sql
│   ├── schema.prisma
│   └── seed.ts
├── scripts/
│   └── check-boundaries.mjs
├── src/
│   ├── app/                              # route, Server Component, Route Handler, UI composition
│   │   ├── (auth)/
│   │   ├── (dashboard)/
│   │   ├── api/
│   │   │   ├── orders/                   # cursor list adapter
│   │   │   ├── notifications/
│   │   │   ├── realtime/token/
│   │   │   └── public/orders/[token]/
│   │   └── track/[token]/                # public server-rendered page
│   ├── modules/
│   │   ├── authz/
│   │   │   ├── domain/                   # Actor và permission primitives
│   │   │   ├── policies/                 # order visibility/command authorization
│   │   │   ├── server/                   # fresh actor resolver và guards
│   │   │   └── index.ts                  # public contract
│   │   ├── orders/
│   │   │   ├── actions.ts                # thin async Server Action adapters
│   │   │   ├── queries.ts                # thin server query adapters
│   │   │   ├── application/
│   │   │   │   ├── commands/             # một mutation intent mỗi file
│   │   │   │   └── queries/              # list/detail/dashboard
│   │   │   ├── domain/                   # pure state machines và domain errors
│   │   │   ├── client/                   # direct-upload client orchestration
│   │   │   └── server/                   # signed photo read URLs
│   │   ├── notifications/
│   │   │   ├── application/
│   │   │   ├── events/
│   │   │   ├── persistence/
│   │   │   ├── recipients/
│   │   │   └── settings/
│   │   ├── tracking/
│   │   │   ├── actions.ts                # public Server Action adapters
│   │   │   ├── application/
│   │   │   ├── client/
│   │   │   ├── domain/
│   │   │   └── server/
│   │   ├── realtime/
│   │   │   ├── actions.ts                # secure server publisher
│   │   │   ├── browserEvents.ts
│   │   │   └── context/
│   │   ├── users/
│   │   │   ├── actions.ts                 # thin async Server Action adapters
│   │   │   └── commands/
│   │   ├── roles/
│   │   ├── calendar/
│   │   └── audit/
│   ├── infrastructure/
│   │   ├── auth.ts
│   │   ├── db.ts
│   │   ├── distributedRateLimit.ts
│   │   ├── logger.ts
│   │   ├── requestContext.ts
│   │   └── commandTimer.ts
│   ├── shared/
│   │   ├── components/
│   │   ├── context/                      # Notification và dirty-form contexts
│   │   ├── hooks/
│   │   └── utils/                        # pure date/timezone; SLA là server-only
│   ├── types/turnstile.d.ts
│   └── __tests__/
├── eslint.config.mjs
├── prisma.config.ts
├── vitest.config.mts
└── package.json
```

### Quy tắc dependency

1. `app/` gọi public `actions.ts`/`queries.ts`, không import `modules/*/application/*`.
2. `domain/` không phụ thuộc React, Next.js, Prisma client, Supabase hoặc auth session.
3. `application/` điều phối use case; command nội bộ là `server-only`, không phải Server Action public.
4. Chỉ public action adapter có `"use server"` và chỉ export async function.
5. `shared/` không import từ `app/`.
6. Client component không import Prisma, Supabase admin hoặc server-only utility.
7. Mọi order read/mutation phải đi qua visibility/authorization policy, không dựa vào việc UI có ẩn nút hay không.

## 4. Các luồng hoạt động chính

### 4.1. Đọc danh sách order

```mermaid
flowchart LR
  A["Orders page / GET api/orders"] --> B["Fresh Actor"]
  B --> C["getOrderList"]
  C --> D["Visibility + deletedAt null + filters"]
  D --> E["Prisma orderBy createdAt,id"]
  E --> F["take + 1"]
  F --> G["orders + hasMore + opaque cursor"]
```

- Tất cả filter chạy trong Prisma trước `take`.
- Cursor encode cặp `(createdAt, id)` để ổn định khi nhiều order có cùng thời gian.
- UI chỉ append đúng page mới; đổi filter làm remount bảng, realtime refresh vẫn giữ các page đã tải và hòa first page mới.
- Detail và dashboard dùng cùng row visibility nên một role không thể thấy order ở detail nếu list không cho phép.

### 4.2. Mutation status/payment/delivery

```mermaid
sequenceDiagram
  participant UI
  participant Adapter as actions.ts
  participant Command
  participant DB
  participant RT as Realtime
  UI->>Adapter: intent + orderId + version
  Adapter->>Command: validated input
  Command->>DB: transaction
  Note over Command,DB: fresh actor, row scope, permission, state machine
  Command->>DB: update where id + version; version = version + 1
  Command->>DB: audit log + notification inbox
  DB-->>Command: commit
  Command-->>RT: publish fire-and-forget after commit
  Command-->>UI: next version
```

- `transitionOrderStatus`, `updatePayment`, `updateDeliveryInfo`, `assignDriver` và `updateBasicInfo` là các command độc lập.
- Payment approve tách khỏi payment update; chỉ `AWAIT_APPROVAL → PAID` được duyệt trực tiếp.
- Thiếu proof bắt buộc hoặc version đã cũ sẽ fail trước khi công bố thành công.
- UI giữ `currentVersion` giữa các intent nối tiếp và refresh sau khi hoàn tất.

### 4.3. Tạo order có ảnh thanh toán

```mermaid
sequenceDiagram
  participant Browser
  participant App
  participant Storage as Supabase Storage
  participant DB
  Browser->>App: createOrder(mutationId, dữ liệu)
  App->>DB: tạo DRAFT + idempotency record
  App-->>Browser: orderId + version
  Browser->>App: issueUploadUrl(orderId, photoType, metadata)
  App-->>Browser: signed URL + exact storage path
  Browser->>Storage: upload trực tiếp
  Browser->>App: finalizeUploads(paths, version)
  App->>Storage: xác minh object/metadata
  App->>DB: tạo DeliveryPhoto + transition AWAIT_APPROVAL + log/notification
  App-->>Browser: success + next version
```

- Nếu create được retry với cùng `mutationId`, không tạo order trùng.
- Storage path chứa actor/order/photo type và UUID; client không tự chọn path tùy ý.
- Database lưu storage key; URL đọc được ký ngắn hạn khi query.
- `DeliveryPhoto.filePath` unique giúp finalize idempotent.
- Nếu một upload hoặc finalize lỗi, client gọi cleanup; server chỉ xóa object chưa finalize thuộc đúng actor/order/photo type.
- Nếu upload/finalize thất bại, order vẫn là draft trung thực, không giả vờ đã chờ duyệt.

### 4.4. Public tracking

```mermaid
flowchart LR
  A["Nhân viên tạo link"] --> B["Random opaque token"]
  B --> C["DB lưu SHA-256 hash + scopes"]
  B --> D["Khách mở /track/token"]
  D --> E["Distributed rate limit"]
  E --> F["Hash token + check revoked/expiry"]
  F --> G["Scoped order DTO"]
  G --> H["Signed AFTER/RECEIPT photo URLs"]
  H --> I["Server-rendered public page"]
```

- Raw token chỉ xuất hiện trong link trả cho người tạo; database không lưu raw token.
- Link có thể thu hồi bằng `revokedAt` mà không đổi order code.
- Expiry bám `deliveredAt`, không bám `updatedAt`.
- Public page chỉ trả field cho phép và chỉ ảnh `AFTER_DELIVERY`/`RECEIPT` theo scope.
- API và page dùng PostgreSQL rate-limit bucket nên giới hạn không bị tách theo instance.

### 4.5. Notification và realtime

```mermaid
flowchart LR
  A["Order command transaction"] --> B["Resolve recipients set-based"]
  B --> C["Notification inbox rows"]
  C --> D["Commit"]
  D --> E["Secure realtime publish"]
  E --> F["RealtimeContext browser event"]
  F --> G["NotificationContext"]
  G --> H["Navbar badge"]
  G --> I["Notification page"]
  G --> J["Toast"]
```

- Recipient resolver không còn query permission theo từng rule/người nhận.
- Notification DB là dữ liệu bền vững; realtime là tín hiệu nhanh sau commit.
- Nếu realtime bị lỡ, SSR/query notification vẫn phục hồi đúng state.
- `NotificationContext` quản lý hydrate, load-more và mark-read cho mọi consumer.

### 4.6. Quản trị user/role

- Mỗi thao tác create, edit profile, assign role, reset password, toggle active và delete dùng command riêng.
- Actor và permission được đọc lại từ DB.
- Không cho tự vô hiệu hóa/xóa chính mình hoặc làm mất admin cuối cùng; kiểm tra last-admin chạy trong transaction `Serializable` để tránh race giữa hai quản trị viên.
- Thay role/quyền/active/password/số điện thoại tăng `sessionVersion` trong cùng DB update để thu hồi session cũ.
- Người không phải admin không thể tạo admin account.

## 5. Thay đổi database

Migration chính thức:

```text
prisma/migrations/20260817120000_complete_order_refactor/migration.sql
```

Migration thực hiện:

- Thêm `Order.version`, `deliveredAt`, `deletedAt`, `deletedById` và backfill `deliveredAt` cho order đã giao.
- Đổi `OrderStatusLog.orderId` thành nullable, FK `ON DELETE SET NULL`.
- Dedupe exact duplicate photo path trước khi tạo unique index.
- Tạo `mutation_idempotency`, `tracking_tokens`, `rate_limit_buckets` và các index/FK.
- Tạo permission `order:view:entire`, `order:update:basic` và gán role mặc định theo migration.

Không chạy `prisma db push` cho thay đổi này. Quy trình rollout đề xuất:

```bash
npm run db:validate
npm run db:deploy
npm run build
```

`npm run db:deploy` chỉ chạy sau khi đã backup database, review SQL và chọn đúng môi trường. Refactor hiện tại **không tự chạy lệnh deploy migration**.

## 6. Điều kiện vận hành bên ngoài source code

- Supabase bucket `photos` phải là private; chỉ server service role được quản trị object.
- Cần có đúng biến môi trường cho database, auth, Supabase, realtime và Turnstile.
- `APP_URL` hoặc `NEXTAUTH_URL` nên được cấu hình ở production để link tracking có origin chuẩn.
- Nên có maintenance job xóa rate-limit bucket và idempotency record đã hết hạn khi dữ liệu tăng lớn.
- Nên cấu hình storage lifecycle để dọn object upload dở dang khi browser đóng trước lúc gọi cleanup.
- Trước rollout nên smoke-test bằng các role admin, coordinator, sales, delivery và accountant.

## 7. Quality gate đã xác minh

Tại thời điểm cập nhật tài liệu:

- `npm run lint:check`: pass, 0 warning.
- `npm run lint:boundaries`: pass.
- `npm run typecheck`: pass.
- `npm run db:validate`: pass.
- `npm test -- --run`: 12 test files, 61 tests pass.
- `npm run build`: pass; Next.js production build thành công cho toàn bộ route.

Script `npm run ci` chạy tuần tự toàn bộ lint, boundary, type-check, schema, test và build để ngăn cấu trúc cũ quay lại.

## 8. Phạm vi hoàn tất

Refactor được xem là hoàn tất ở mức source code và contract migration:

- Call site order/user/tracking/notification chính đã chuyển sang contract mới.
- God actions/services và route component trùng lặp đã bị loại bỏ.
- Read path, mutation path, upload, public tracking và client notification đã chạy theo cấu trúc mới.
- Boundary được kiểm tra tự động và production build đã qua.

Hai việc thuộc rollout, không phải source refactor, vẫn cần người vận hành thực hiện:

1. Áp migration vào database mục tiêu sau backup/review.
2. Xác nhận bucket `photos` private và smoke-test tích hợp với Supabase/realtime trên môi trường triển khai.
