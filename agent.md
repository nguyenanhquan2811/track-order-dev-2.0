# Bàn giao kiến trúc dự án

Tài liệu này mô tả trạng thái source code hiện tại để developer hoặc coding agent tiếp tục bảo trì an toàn. Khi tài liệu cũ mâu thuẫn với code, ưu tiên `prisma/schema.prisma`, migration mới nhất, state machine và implementation hiện tại.

## 1. Tổng quan hệ thống

Đây là modular monolith chạy trên Next.js App Router. Chức năng chính:

- Quản lý đơn hàng, SLA, giao hàng, thanh toán và ảnh minh chứng.
- Đăng nhập credentials, session JWT có thể thu hồi và RBAC theo permission.
- Phân vùng dữ liệu đơn hàng theo actor/role.
- Audit log và notification inbox bền vững.
- Supabase Realtime cho tín hiệu cập nhật nhanh và Web Push qua durable outbox.
- Link tracking công khai có thể thu hồi, giới hạn tốc độ và tự hết hạn.
- Quản lý user, role, lịch nghỉ và cấu hình ngày/giờ làm việc.

Stack hiện tại: Next.js 16, React 19, TypeScript, Prisma 6, PostgreSQL/Supabase, Auth.js/NextAuth 5 beta, Zod, Vitest và ESLint.

## 2. Hướng phụ thuộc

```text
src/app (route, page, route handler, UI composition)
    ↓
public module adapter (actions.ts, queries.ts)
    ↓
application command/query
    ↓
domain rule + authorization policy
    ↓
infrastructure (Prisma, Auth, Supabase, logging, rate limit)
```

Các quy tắc bắt buộc:

1. `src/app/` chỉ gọi contract công khai của module; không import sâu từ `application/` hoặc `commands/`.
2. `domain/` phải giữ thuần, không phụ thuộc React, Next.js, Prisma client, Supabase hoặc session.
3. Command/query trong `application/` điều phối use case và là server-only; public Server Action chỉ là adapter mỏng.
4. Chỉ adapter public có `"use server"`, và file Server Action chỉ export async function.
5. `src/shared/` không import ngược từ `src/app/`.
6. Client Component không được import Prisma, Supabase admin hoặc utility server-only.
7. Ẩn nút trên UI không phải kiểm tra bảo mật. Mọi read/mutation phải áp actor, permission và row visibility phía server.
8. Chạy `npm run lint:boundaries` sau khi thay đổi import. Script cũng phát hiện cycle.

## 3. Cấu trúc thư mục

```text
prisma/
  schema.prisma              # schema dữ liệu chuẩn
  migrations/                # lịch sử migration; không thay bằng db push
  seed.ts                    # role, permission, notification rule, lịch và demo opt-in
scripts/
  check-boundaries.mjs       # kiểm tra dependency boundary/import cycle
src/
  app/                       # App Router, page, layout, Route Handler
  modules/
    authz/                   # Actor, guard, visibility và command policy
    orders/                  # Order domain, command/query, upload và public adapters
    notifications/           # Catalog, event, recipient, inbox, preference và Web Push
    realtime/                # Server broadcast và browser subscriptions
    tracking/                # Opaque tracking token và public order projection
    users/                   # Registration và command quản trị user
    roles/                   # Role/permission management
    calendar/                # Ngày nghỉ và giờ làm việc
    audit/                   # Truy vấn lịch sử thao tác
  infrastructure/            # DB, Auth, request context, logger, CSP, rate limit
  lib/                       # Supabase client và crypto helper
  permissions/               # Registry mã quyền dùng thống nhất
  shared/                    # Component, context, hook và utility dùng chung
  __tests__/                 # Test domain, security, authorization và query
docs/                        # Tài liệu refactor và rollout Web Push
public/sw.js                 # Service worker Web Push
```

## 4. Các luồng quan trọng

### Authentication và authorization

- NextAuth dùng Credentials provider; username thực tế là số điện thoại.
- Login/registration đều xác minh Cloudflare Turnstile và dùng rate limit lưu trong PostgreSQL, vì vậy giới hạn vẫn đúng khi chạy nhiều instance.
- User đăng ký công khai luôn có `isActive=false` và chưa có role. Admin phải kích hoạt và gán role.
- JWT chứa thông tin phục vụ UI, nhưng authorization nhạy cảm dùng actor đọc mới từ database.
- Đổi role hoặc permission làm tăng `User.authorizationVersion`; JWT hiện tại tự đồng bộ claims và được ký lại nên user không phải đăng nhập lại. Đổi trạng thái active, mật khẩu hoặc thông tin đăng nhập mới tăng `User.sessionVersion` để thu hồi phiên cũ.
- `src/proxy.ts` bảo vệ route, kiểm tra trusted host và gắn CSP nonce. Không đặt business authorization chỉ ở proxy.
- Nguồn mã permission chuẩn là `src/permissions/registry.ts`; seed phải được cập nhật đồng bộ khi thêm mã quyền.

### Order read và row visibility

- `src/modules/authz/policies/orderVisibility.ts` là nguồn rule chính cho scope đơn hàng.
- List, detail, dashboard, audit, tracking generation và command phải dùng cùng policy tương ứng.
- Query danh sách dùng cursor ổn định theo `(createdAt, id)`; filter phải chạy trong Prisma trước `take`.
- `order:view:entire` cho phép nhìn toàn bộ. Sales chủ yếu thấy đơn do mình tạo; delivery thấy đơn được giao cho mình và, ở list, đơn chưa có người giao.

### Order mutation

- Mỗi intent có command riêng: create, basic info, delivery info, assign driver, status, payment, photo và delete.
- `Order.version` là optimistic concurrency token. Mutation phải update có điều kiện theo `id + version`, tăng version khi thành công và trả conflict nếu version cũ.
- Trạng thái đơn chỉ thay đổi theo `orders/domain/orderStateMachine.ts`.
- Trạng thái thanh toán chỉ thay đổi theo `orders/domain/paymentStateMachine.ts`; duyệt thanh toán là flow riêng cho `AWAIT_APPROVAL → PAID`.
- Business mutation, audit/event, notification inbox và push outbox phải được ghi trong cùng transaction.
- Chỉ phát Realtime/Push sau khi transaction commit qua `publishCommittedOrderMutation`.

### Xóa đơn hàng

- Hệ thống hiện tại **hard-delete** order bằng optimistic concurrency.
- `OrderStatusLog`, `DeliveryPhoto` và `TrackingToken` bị cascade theo order. `NotificationEvent`/`UserNotification` giữ snapshot và FK nullable để notification xóa đơn vẫn đọc được.
- Sau khi database commit, server cố xóa object trong bucket `photos`; lỗi Storage chỉ được log và không khôi phục dữ liệu database.
- Một số đoạn trong `docs/refactor-architecture-and-flows.md` vẫn mô tả soft delete của giai đoạn refactor trước. Migration `20260824150000_hard_delete_order_logs` và `20260824163000_remove_order_soft_delete` cùng code hiện tại mới là nguồn đúng.

### Upload ảnh

- Bucket Supabase bắt buộc tên `photos` và phải private.
- Flow: client xin signed upload ticket → browser upload trực tiếp → server xác minh object/path/metadata → transaction tạo `DeliveryPhoto`.
- MIME được chấp nhận: JPEG, PNG, WebP và HEIC. Giới hạn ticket hiện tại là 5 MB mỗi ảnh; tối đa 10 ảnh trong một lần finalize.
- Storage path do server tạo theo `orders/{orderId}/{photoType}/{actorId}-{uuid}.{ext}`. Không cho client tự chọn path.
- `DeliveryPhoto.filePath` là storage key unique, không phải public URL.
- Khi upload/finalize lỗi, client gọi discard theo best effort. Nên cấu hình Storage lifecycle để dọn upload dở dang khi browser đóng giữa luồng.

### Notification, Realtime và Web Push

- `NotificationEvent` là domain event bền vững; `UserNotification` là inbox theo user.
- Recipient được resolve từ notification rule + permission + preference cá nhân trong transaction.
- `PushDelivery` là durable outbox theo từng subscription, có claim bằng `FOR UPDATE SKIP LOCKED`, retry/backoff, reclaim lock và trạng thái terminal.
- Mutation cố drain push ngay sau commit. Supabase Cron gọi `/api/internal/push/drain` mỗi 5 phút làm fallback và `/api/internal/push/cleanup` hằng ngày.
- Internal worker endpoint xác thực Bearer token bằng `PUSH_WORKER_SECRET`.
- Realtime là tín hiệu nhanh, không phải source of truth. Client phải reconcile từ notification inbox sau reconnect/token rotation.
- Private channel có tên HMAC từ `CHANNEL_SECRET`. JWT Realtime ngắn hạn được ký bằng `SUPABASE_JWT_SECRET` và policy kiểm tra cả `session_version` lẫn `authorization_version`.
- Không rotate VAPID key tùy tiện; subscription hiện tại gắn với public key và sẽ phải subscribe lại khi đổi key.

### Public tracking

- Tracking dùng 32 byte random opaque token; raw token chỉ xuất hiện trong link trả về, database chỉ lưu SHA-256 hash.
- Link có scope, có thể revoke và hết hạn 7 ngày sau thời điểm giao hàng.
- Public projection chỉ trả các field được phép và chỉ ký URL đọc cho ảnh `AFTER_DELIVERY`/`RECEIPT` khi scope cho phép.
- API/page tracking dùng distributed rate limit trong PostgreSQL.
- `TRACKING_ENCRYPTION_KEY` là biến legacy, không còn được implementation hiện tại sử dụng.

## 5. Mô hình dữ liệu cần nhớ

- RBAC: `User`, `Role`, `Permission`, `RolePermission`.
- Order: `Order`, `OrderStatusLog`, `DeliveryPhoto`.
- SLA/calendar: `HolidayCalendar`, `SystemSetting`.
- Notification: `NotificationEvent`, `NotificationRule`, `NotificationRulePermission`, `UserNotificationPreference`, `UserNotification`.
- Web Push: `PushSubscription`, `PushDelivery`, `PushWorkerState`.
- Reliability/security: `MutationIdempotency`, `TrackingToken`, `RateLimitBucket`.

Thay đổi schema phải đi theo trình tự:

1. Sửa `prisma/schema.prisma`.
2. Tạo migration có tên rõ nghĩa bằng `npm run db:migrate -- --name <ten>` trên database phát triển.
3. Review SQL, đặc biệt cascade, backfill, unique index và Supabase RLS/policy.
4. Cập nhật seed/query/type/test liên quan.
5. Chạy quality gate; production chỉ dùng `npm run db:deploy` sau backup.

Không chạy `prisma db push` để thay thế migration.

## 6. Checklist khi thêm hoặc sửa use case

Đối với mutation:

1. Tạo/cập nhật schema Zod ở boundary.
2. Lấy fresh actor và kiểm tra permission + row scope.
3. Kiểm tra state machine/invariant trong domain.
4. Dùng transaction; với order update phải giữ optimistic concurrency.
5. Ghi audit/event/inbox/outbox trong cùng transaction nếu use case phát sinh notification.
6. Chỉ publish external side effect sau commit; side effect lỗi không được rollback giả transaction đã commit.
7. Revalidate đúng path và trả lỗi domain có thể hiển thị an toàn.
8. Thêm test cho success, forbidden, invalid transition, stale version và retry/idempotency nếu có.

Đối với query:

1. Không tin filter/actor từ client.
2. Áp visibility trong Prisma query, trước pagination.
3. Chỉ select field cần dùng; public DTO không được lộ internal field.
4. Pagination phải deterministic và không filter sau `take`.

## 7. Biến môi trường và dịch vụ ngoài

Nhóm bắt buộc để chạy đầy đủ:

- Database: `DATABASE_URL`, `DIRECT_URL`.
- Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- Auth/origin: `AUTH_SECRET`, `AUTH_URL`; production nên có `APP_URL`.
- Turnstile: `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
- Realtime: `SUPABASE_JWT_SECRET`, `CHANNEL_SECRET`.
- Web Push: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_WORKER_SECRET`.

Lưu ý drift hiện tại của `.env.example`:

- `APP_URL` được code hỗ trợ nhưng chưa có sẵn trong example.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` chưa được code đọc; browser client đang dùng `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- `TRACKING_ENCRYPTION_KEY` chưa được code đọc sau khi tracking chuyển sang opaque token.
- `SEED_DEMO_DATA` và `SEED_DEMO_PASSWORD` chỉ dành cho seed local và không nên để lại ở production.

Không log secret, raw tracking token, password, Supabase service-role key, Web Push endpoint/key hoặc dữ liệu nhạy cảm của khách hàng.

## 8. Quality gate và lệnh chẩn đoán

```bash
npm run lint:check
npm run lint:boundaries
npm run typecheck
npm run db:validate
npm test
npm run build
```

`npm run ci` chạy tuần tự toàn bộ các bước trên. Test dùng Node environment và alias `server-only` sang stub trong `scripts/server-only-stub.mjs`.

Khi lỗi tích hợp:

- Kiểm tra migration status và project Supabase trước khi sửa query để né lỗi schema.
- Kiểm tra bucket `photos`/key cùng project khi signed upload lỗi.
- Kiểm tra policy `realtime.messages`, JWT secret và session version khi private channel không subscribe.
- Kiểm tra `PushWorkerState`, queue `PushDelivery`, cron history và internal health endpoint khi push bị trễ.
- Dùng structured logger hiện có; tránh thêm `console` phía server cho dữ liệu nhạy cảm.

## 9. Các lưu ý vận hành

- Migration có tham chiếu schema Supabase Realtime; dự án không hỗ trợ đầy đủ PostgreSQL thuần nếu không tự thay thế phần tích hợp đó.
- Seed bị chặn tuyệt đối ở production. Demo seed là opt-in và dùng một mật khẩu chung, chỉ phù hợp local/test.
- Registration không gửi SMS thật dù một chuỗi UI cũ có thể nói kiểm tra SMS; trạng thái thực tế là chờ admin kích hoạt.
- `next.config.ts` đặt Server Action body limit 4 MB, nhưng luồng ảnh chính upload trực tiếp lên Storage nên không đưa buffer ảnh qua Server Action.
- Output build là `standalone`; vẫn cần chạy migration riêng, build không tự apply migration.
- Realtime/Push là eventual side effect sau commit. Database inbox và dữ liệu order mới là nguồn phục hồi.
- Cần backup và smoke-test đủ các role `admin`, `sales`, `coordinator`, `delivery`, `accountant` trước rollout thay đổi authorization hoặc migration.
- Tài liệu rollout Web Push chi tiết nằm ở `docs/web-push-rollout.md`; tài liệu refactor dài nằm ở `docs/refactor-architecture-and-flows.md`, nhưng phải đối chiếu các migration mới hơn ngày tài liệu đó.
