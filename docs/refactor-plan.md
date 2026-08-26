# Kế hoạch refactor kiến trúc và hiệu năng

> Dự án: Track Order Status App  
> Audit snapshot: commit `a9f944f`  
> Ngày lập kế hoạch: 2026-08-16  
> Phạm vi: kiến trúc App Router, authorization, dữ liệu, transaction, serverless, realtime, notification, upload và UX

## 1. Mục tiêu

Đưa codebase về trạng thái đủ an toàn để bước sang giai đoạn phát triển mở rộng, với các mục tiêu:

- Dễ bảo trì và mở rộng theo module nghiệp vụ.
- Không còn đường mutation sai quyền hoặc dựa vào UI để bảo mật.
- Không mất dữ liệu do concurrent update, upload lỗi hoặc delete không đồng bộ.
- Giảm số DB statement, function invocation, payload và serverless amplification.
- Không làm giảm UX: không mất input, không mất scroll, không tải lại toàn trang và không hiển thị dữ liệu stale vô thời hạn.
- Có test, metric, feature flag và rollback cho từng phase.

Đây không phải kế hoạch rewrite toàn bộ. Phương án được chọn là refactor modular monolith theo từng vertical slice, triển khai bằng mô hình expand–migrate–contract.

## 2. Kết luận audit

App Router và hướng modular monolith hiện tại vẫn phù hợp. Điểm nghẽn nằm ở authorization, transaction boundary, query design, client state và realtime—not ở bản thân Next.js App Router.

Codebase chưa nên mở rộng tính năng ngay vì còn các blocker có thể gây:

- User đã bị thu hồi role vẫn giữ quyền cũ.
- Mutation order trái phép qua Server Action.
- Kết quả phân trang thiếu/sai.
- Lost update khi hai người thao tác đồng thời.
- Order chờ duyệt nhưng không có chứng từ bắt buộc.
- Audit history biến mất khi xóa order.
- Form đang nhập bị realtime refresh ghi đè.
- Một mutation gây hàng loạt route refresh và DB query trên các client khác.

## 3. Baseline hiện tại

| Hạng mục | Kết quả |
|---|---:|
| Next.js production build | Pass |
| TypeScript check | Pass |
| Prisma schema validate | Pass |
| Notification unit tests | 4/4 pass |
| ESLint | 57 errors, 28 warnings |
| Integration tests | Chưa có |
| E2E tests | Chưa có |
| CI quality gate | Chưa có |
| Tổng TypeScript/TSX | Khoảng 15.500 dòng |
| Code dưới `use client` | Khoảng 6.900 dòng |

Các file có kích thước lớn:

- `src/app/(dashboard)/orders/[id]/UploadImage.tsx`: 744 dòng.
- `src/modules/orders/actions.ts`: 675 dòng.
- `src/app/(dashboard)/orders/create/CreateOrderForm.tsx`: 619 dòng.
- `src/app/(dashboard)/page.tsx`: 545 dòng.
- `src/app/(dashboard)/orders/[id]/OrderActionPanel.tsx`: 487 dòng.

Prisma cũng cảnh báo cấu hình `package.json#prisma` sẽ bị loại bỏ trong Prisma 7 và cần chuyển sang `prisma.config.ts`.

## 4. Findings theo mức độ ưu tiên

### 4.1. P0 — Session và authorization

#### P0.1. Gỡ role không thu hồi permission đang có trong JWT

Vị trí:

- `src/infrastructure/auth.ts:109-149`.
- `src/modules/roles/actions.ts:138-155`.
- `src/modules/users/actions.ts:22-85`.

Khi role bị đổi thành `null`, JWT callback không clear permission vì chỉ cập nhật khi `fullUser.role` tồn tại. Tuy nhiên mốc đồng bộ vẫn được cập nhật, khiến phiên hiện tại giữ permission cũ lâu dài.

Yêu cầu sửa:

- User không tồn tại, inactive hoặc không có role phải bị clear `permissions`, `roleId`, realtime credentials và đánh dấu revoked.
- Thêm `authzVersion` hoặc `sessionVersion`, tăng atomically khi active, role, permission hoặc password thay đổi.
- Mutation nhạy cảm phải đọc actor/permission hiện tại từ DB, không chỉ tin JWT.
- Mọi authorization failure phải fail closed.

#### P0.2. Order mutation có đường bypass permission

Vị trí:

- `src/modules/orders/actions.ts:320-425`.
- `src/modules/orders/transitions.ts:125-129`.
- `src/modules/orders/services/actions.services.ts:266-316`.

Các vấn đề:

- `updateOrderStatusAction` đã comment bỏ `requirePermission`.
- Nhánh `PREPARED + SELF_PICKUP` trả thẳng `DELIVERED`, `NO_STOCK`, `CANCELLED` mà không kiểm tra permission.
- User có `ORDER.UPDATE_DELIVERY` được coi như có quyền đổi tài xế; action không kiểm tra actor có quyền trên row hiện tại.
- Một tài xế có thể gọi trực tiếp action để reassign order không thuộc mình nếu order chưa ở trạng thái khóa.

Yêu cầu sửa:

- Tách command theo intent; không dùng một action để vừa đổi status, payment, delivery info và delivery person.
- Mỗi command có authorization matrix riêng gồm permission, row scope, ownership và allowed states.
- State machine server phải là nguồn authority duy nhất; UI chỉ dùng để hiển thị.
- Không tồn tại nhánh transition đặc biệt bỏ qua policy.

#### P0.3. Sửa thông tin cơ bản dùng sai permission

Vị trí: `src/modules/orders/actions.ts:432-559`.

Action đang dùng `ORDER.VIEW_DETAIL_PUBLIC` thay vì quyền update, không runtime-validate DTO và không kiểm tra order ownership. Sales mặc định có permission này nên có thể gọi action trực tiếp để sửa order ngoài scope dự kiến.

Yêu cầu sửa:

- Tạo permission rõ nghĩa `ORDER_BASIC_UPDATE`.
- Validate bằng Zod ở server.
- Áp dụng cùng row-scope policy với query.
- Không cho đổi `orderCode` nếu business không cho phép; nếu cho phép phải normalize và xử lý unique conflict.

#### P0.4. Data visibility không được thực thi nhất quán

Vị trí:

- `src/modules/orders/queries.ts:9-138`.
- `src/modules/orders/queries.ts:145-230`.
- `src/app/(dashboard)/page.tsx:18-197`.

Comment mô tả sales chỉ thấy order mình tạo và delivery chỉ thấy order được gán, nhưng list query không thêm predicate scope. Detail lại suy luận scope từ tổ hợp permission, còn dashboard query toàn hệ thống.

Yêu cầu quyết định product trước khi code:

- Sales có được xem tất cả order hay chỉ order mình tạo?
- Delivery có được xem order chưa gán để claim không?
- Accountant có được xem thông tin vận chuyển/ảnh giao hàng không?
- Dashboard là toàn hệ thống hay scoped theo actor?

Sau khi chốt, tạo duy nhất `buildOrderVisibilityWhere(actor)` và dùng cho list, detail, dashboard, audit, realtime và mọi command.

#### P0.5. Payment transition thiếu invariant

Vị trí: `src/modules/orders/services/actions.services.ts:189-238`.

Rule “chỉ duyệt `AWAIT_APPROVAL → PAID`” đang bị comment. Người có `PAYMENT.APPROVE` có thể chuyển trạng thái khác sang `PAID` nếu có ảnh.

Yêu cầu sửa:

- Payment state machine độc lập.
- Approval chỉ chạy trên trạng thái cho phép.
- Proof requirement được kiểm tra trong cùng transaction với payment update.
- Proof không được xóa sau khi payment đã approved, trừ command đặc biệt có audit.

### 4.2. P0 — Correctness và data integrity

#### P0.6. Filter chạy sau pagination

Vị trí: `src/modules/orders/queries.ts:85-138`.

Query lấy `take + 1`, tính `hasMore`, sau đó mới lọc `ownByMe` và SLA. Kết quả có thể thiếu item, `hasMore` sai và khi page đầu rỗng UI không mount sentinel để tải tiếp.

Ngoài ra khi `ownByMe` được dùng, hàm return trước nên SLA filter có thể bị bỏ qua hoàn toàn.

Yêu cầu sửa:

- Validate query params bằng Zod.
- Compose visibility và tất cả filter vào Prisma `where` trước `take`.
- Clamp page size.
- Cursor ổn định theo `(createdAt DESC, id DESC)`.
- Tạo test cho mọi tổ hợp filter và các row có cùng timestamp.

#### P0.7. Infinite scroll tải lại toàn bộ dữ liệu cũ

Vị trí:

- `src/app/(dashboard)/orders/OrdersTable.tsx:103-128`.
- `src/app/(dashboard)/RecentOrdersSentinel.tsx:18-28`.

Mỗi lần load-more tăng `limit` rồi query từ đầu. Sau năm lần tải 100 row, server phải đọc/trả tổng 1.500 row để hiển thị 500 row.

Yêu cầu sửa:

- Initial page do Server Component render.
- Client gọi cursor endpoint lấy đúng một page và append.
- Giữ filter trên URL nhưng không dùng URL `limit` làm accumulated state.
- Preserve scroll và loaded pages khi back navigation.

#### P0.8. Create order có thể thành công khi upload chứng từ thất bại

Vị trí: `src/modules/orders/actions.ts:128-307`.

Order, audit và notification commit trước. Upload chạy sau commit; lỗi bị log rồi action vẫn trả `success: true`. Có thể tồn tại order `AWAIT_APPROVAL` nhưng không có proof bắt buộc.

Yêu cầu sửa:

- Upload proof vào temporary object trước khi finalize order, hoặc tạo explicit draft/pending workflow.
- Finalize command phải verify toàn bộ object trước khi chuyển payment sang `AWAIT_APPROVAL`.
- Không báo success nếu business outcome chưa hoàn tất.
- Dùng idempotency key để retry không tạo duplicate order/event.

#### P0.9. Lost update khi concurrent mutation

Vị trí:

- `src/modules/orders/actions.ts:342-402`.
- `src/modules/orders/services/recordUpdateOrder.ts:143-163`.

Order được đọc và validate ngoài transaction. Transaction update chỉ theo `id`, nên hai request có thể cùng pass từ một version cũ, last-write-wins và tạo log với cùng `fromStatus`.

Yêu cầu sửa:

- Thêm `Order.version Int @default(0)`.
- Re-read/validate trong transaction.
- Conditional update theo `{ id, version }` và increment version.
- Nếu update count bằng 0, trả typed conflict thay vì generic error.
- UI hiển thị conflict và cho người dùng reload/merge.

#### P0.10. Calendar có thể làm SLA loop vô hạn

Vị trí:

- `src/modules/calendar/schema.ts:3-7`.
- `src/shared/utils/sla.ts:143-179`.

Schema không đảm bảo `workEndTime > workStartTime`. Khi số phút làm việc bằng 0 hoặc âm, SLA loop có thể không bao giờ kết thúc.

Yêu cầu sửa:

- Semantic validation `start < end`.
- Validate work days hợp lệ và không trùng.
- Maximum iteration guard trong SLA calculator.
- Unit/property tests cho calendar edge cases.

#### P0.11. Xóa order làm mất audit history

Vị trí:

- `src/modules/orders/actions.ts:611-640`.
- `prisma/schema.prisma:181-210`.

Delete action tạo `DELETE_ORDER` log rồi xóa order. Quan hệ `OrderStatusLog.order` là `onDelete: Cascade`, vì vậy delete log vừa tạo và toàn bộ history bị xóa.

Yêu cầu sửa:

- Ưu tiên soft delete với `deletedAt`, `deletedById`.
- Audit event phải immutable và giữ snapshot, không phụ thuộc order còn tồn tại.
- Storage cleanup chạy sau qua outbox/worker.
- Hard delete chỉ dành cho retention job có policy rõ ràng.

### 4.3. P1 — Serverless và hiệu năng

#### P1.1. Dashboard chạy khoảng 14 DB statements tuần tự

Vị trí: `src/app/(dashboard)/page.tsx:34-197`.

Target:

- Một typed aggregate query dùng conditional count.
- Một recent-orders cursor query.
- Chạy hai query song song nếu độc lập.
- Mục tiêu tối đa 2–3 DB statements/request.

#### P1.2. Realtime tạo query storm

Vị trí:

- `src/app/(dashboard)/DashboardRealtimeRefresh.tsx`.
- `src/app/(dashboard)/orders/OrdersTable.tsx:89-101`.
- `src/app/(dashboard)/orders/[id]/OrderDetailRealtimeRefresh.tsx`.

Mỗi mutation phát global event và nhiều màn hình gọi `router.refresh()`. Dashboard chạy lại toàn bộ aggregate; list tải lại accumulated limit; detail có thể reset form.

Target:

- Versioned event envelope.
- Patch row/query cache cục bộ.
- Chỉ invalidate đúng query bị ảnh hưởng.
- Không automatic full-route refresh.
- Reconcile khi reconnect hoặc tab visible.

#### P1.3. Realtime publisher tăng O(recipient)

Vị trí: `src/modules/realtime/actions.ts:40-118`.

Mỗi recipient tạo một private channel, subscribe rồi send. Mutation chờ `Promise.allSettled` và không có hard timeout riêng.

Target ngắn hạn:

- Supabase Broadcast REST batch hoặc `httpSend`.
- Hard timeout và structured metrics.
- Không gửi PII trên global invalidation channel.

Target dài hạn:

- Transaction ghi outbox.
- Worker phát realtime với retry/idempotency.
- Mutation response không phụ thuộc recipient count.

#### P1.4. Notification fanout có nhiều query trong transaction

Vị trí:

- `src/modules/notifications/persistence/prepareNotifications.ts`.
- `src/modules/notifications/recipients/resolveRecipients.ts`.

Mỗi event query rules, mỗi rule query users, rồi query names, create event và user deliveries tuần tự.

Target:

- Batch load rules cho toàn bộ event codes.
- Batch load user names.
- Resolve recipients bằng set-based query.
- Event idempotency.
- Retention/archive policy cho notification đã đọc.
- Fanout lớn chuyển ra outbox worker.

#### P1.5. Auth tạo DB read trên phần lớn request

Vị trí: `src/infrastructure/auth.ts:109-149`.

Target:

- Request-memoized `getCurrentActor()`.
- Proxy chỉ coarse routing/session presence.
- Command là authorization boundary đáng tin cậy.
- Chốt SLA session revoke: immediate hoặc bounded TTL.
- Public route không đi qua DB-auth path khi không cần.

#### P1.6. Connection và region

Yêu cầu vận hành:

- Xác nhận `DATABASE_URL` dùng pooled connection cho workload serverless.
- `DIRECT_URL` chỉ dùng migration/admin workflow.
- Đặt Vercel function region gần database sau khi đo staging.
- Theo dõi pool exhaustion trước khi chỉnh `connection_limit`.
- Index chỉ thay đổi sau `EXPLAIN (ANALYZE, BUFFERS)` và quan sát `pg_stat_user_indexes`.

### 4.4. P1 — Client UX và reliability

#### P1.7. Notification có nhiều source of truth

Hiện Navbar, notification page và Toast tự giữ state riêng, đồng bộ bằng browser custom event.

Race có thể xảy ra khi:

- Realtime append trước, initial fetch cũ overwrite sau.
- Mark-all rollback bằng snapshot cũ làm mất notification vừa đến.
- Hai nguồn cùng mark-read làm unread count giảm hai lần.
- Navbar và page fetch trùng khi mở `/notifications`.

Target:

- Một `NotificationProvider` hoặc query cache duy nhất ở dashboard layout.
- Navbar, page và Toast chỉ subscribe cùng source.
- Initial state hydrate từ server.
- GET chỉ dành cho cursor load-more/reconcile.
- Mark-read dùng mutation adapter/Server Action.

#### P1.8. Realtime có thể làm mất input đang nhập

Vị trí:

- `OrderDetailRealtimeRefresh.tsx:10-16`.
- `OrderActionPanel.tsx:79-90`.
- `OrderBasicInforEdit.tsx:44-51`.

Target:

- Shared dirty-form coordinator.
- Event đến khi form dirty không reset state.
- Hiển thị banner “Dữ liệu trên server đã thay đổi”.
- Cho user giữ bản đang nhập, reload hoặc merge.

#### P1.9. Upload tiêu tốn memory và có race

Vị trí: `src/app/(dashboard)/orders/[id]/UploadImage.tsx` và `CreateOrderForm.tsx`.

Các vấn đề:

- Không guard concurrent upload đầy đủ.
- Nén toàn bộ file bằng `Promise.all`.
- Mỗi file tối đa 3 MB nhưng không giới hạn total size/count; Server Action body limit chỉ 4 MB.
- `URL.createObjectURL` không revoke.
- `ImageBitmap` không close.
- `canvas.toDataURL` tạo thêm base64 copy lớn.
- Camera stream không cleanup khi unmount.

Target:

- Direct signed upload.
- Compression queue concurrency 1–2.
- File count/per-file/total-byte limits.
- Progress và retry theo từng file.
- Cleanup object URL, bitmap và media stream.

#### P1.10. Turnstile có race condition

Vị trí: login/register forms.

Widget chỉ thử render sau timer 50/100 ms trong khi script dùng `afterInteractive`. Nếu script chưa tải xong, widget không render và không retry. Register còn lưu response token vào ref dùng như widget ID.

Target:

- Render từ script `onLoad`/explicit-ready callback.
- Tách widget ID và response token.
- Không log token.
- Reset đúng với expired/error callback.
- Distributed rate limit trước các bước tốn chi phí khi khả thi.

### 4.5. P1 — Public tracking và storage privacy

Vị trí:

- `src/app/api/public/orders/[orderCode]/route.ts`.
- `src/app/track/[token]/page.tsx`.
- `src/app/(dashboard)/generateLinkTracking/actions.ts`.

Các vấn đề:

- Expiry dùng `updatedAt`; edit sau delivered kéo dài link.
- Token chỉ mã hóa order code, không có record để revoke/audit/scope.
- Photo URL public vẫn truy cập được sau khi tracking link trả 410.
- Page client-fetch API tạo waterfall và hai function invocation.
- Text “mã hóa đầu cuối” không đúng mô hình hiện tại.
- Gallery public import component uploader dashboard 744 dòng.

Target:

- Thêm `deliveredAt`, backfill từ status log đầu tiên chuyển `DELIVERED`.
- Opaque random token; DB lưu hash, `expiresAt`, `revokedAt`, scopes.
- Private bucket và short-lived signed read URL.
- Server Component gọi module query trực tiếp nếu không có external consumer.
- Tách lightweight read-only gallery.
- Dùng canonical `APP_URL` đã validate.
- Không gửi raw tracking token vào analytics ngoài ý muốn.

### 4.6. P1/P2 — User administration và operational security

Các vấn đề:

- User edit dùng một permission để đổi profile, password và role.
- Permission `USER.RESET_PASSWORD` tồn tại nhưng chưa được dùng.
- Client có thể gửi bất kỳ role ID nào, kể cả admin.
- Admin được bảo vệ bằng numeric `roleId === 1`.
- Không bảo vệ last active admin/system role.
- Demo seed chứa password cố định và có thể reset account khi rerun.
- Rate limiter dùng process-local `Map`, không đáng tin trên multi-instance Vercel.

Target:

- Tách `editProfile`, `assignRole`, `resetPassword`, `activateUser`.
- Permission riêng cho từng command.
- System role dùng DB flag hoặc slug bất biến, không dùng numeric ID.
- Enforce luôn còn ít nhất một active super-admin.
- Production bootstrap tách khỏi demo seed và có environment guard.
- Vercel Firewall/WAF hoặc distributed limiter.

### 4.7. P2 — Module boundary và maintainability

Các vấn đề:

- Không có `import "server-only"` trong codebase.
- `shared/utils/sla.ts` vừa import Prisma vừa được client dùng để format ngày.
- `orders/transitions.ts` trộn state machine, permission, label, màu, icon và filter helper.
- `shared/components` import ngược từ `app/`.
- Public tracking import component từ dashboard route.
- Notification DTO nằm trong `modules/orders/types.ts`.
- Orders, notifications và realtime có dependency cycle ở tầng type/transport.
- Bốn query trong `modules/deliveries/queries.ts` không có consumer.

Target:

- Tách pure domain khỏi server/data và presentation.
- `server-only` cho DB, auth, admin storage, secret crypto, server query/command.
- `use server` chỉ ở action entry point được client import.
- `app/` chỉ route adapter và composition.
- `shared`/`modules` không import `app`.
- Module sở hữu DTO và UI của chính nó.
- Enforce import boundary và cycle check trong CI.

## 5. Kiến trúc đích

### 5.1. Cấu trúc module

```text
src/
├── app/                         # page/layout/route composition
├── modules/
│   ├── authz/
│   │   ├── domain/
│   │   ├── policies/
│   │   └── server/
│   ├── orders/
│   │   ├── domain/
│   │   ├── application/
│   │   │   ├── commands/
│   │   │   └── queries/
│   │   ├── server/
│   │   ├── ui/
│   │   ├── dto.ts
│   │   └── actions.ts
│   ├── deliveries/
│   ├── notifications/
│   ├── realtime/
│   └── users/
├── infrastructure/             # Prisma, external clients, env
└── shared/                     # pure primitives only
```

### 5.2. Dependency rules

```text
app adapter
    ↓
module action/query adapter
    ↓
application command/query
    ↓
domain policy
    ↓
infrastructure adapter
```

Không cho phép dependency ngược chiều hoặc module gọi Server Action của module khác.

### 5.3. Command transaction template

Mọi mutation quan trọng phải theo cùng flow:

1. Runtime-validate input.
2. Load fresh typed actor.
3. Load aggregate trong transaction.
4. Authorize permission + row scope.
5. Validate state/invariant.
6. Conditional update theo version/idempotency key.
7. Ghi immutable audit và outbox event.
8. Commit.
9. Trả updated DTO/version.
10. Realtime/outbox xử lý ngoài synchronous business transaction.

## 6. Quyết định Route Handler và Server Action

Không tạo một “API service layer” riêng chứa business logic. Route Handler và Server Action chỉ là adapters mỏng cùng gọi application module.

| Use case | Boundary |
|---|---|
| Initial page read | Server Component gọi module query trực tiếp |
| Internal mutation | Server Action |
| Cursor pagination/reconcile | Thin GET Route Handler |
| Public/external contract, webhook | Route Handler |
| Auth/realtime short-lived token | Route Handler |
| Upload authorization/finalize | Server Action |
| Binary upload | Browser upload trực tiếp Supabase |

Lý do:

- Đổi API thành Server Action không tự giảm function invocation; cả hai đều tạo network request.
- Server Actions phù hợp mutation và client hiện dispatch tuần tự.
- GET Route Handler phù hợp read pagination, cancellation và parallel fetching.
- Chi phí Vercel giảm chủ yếu bằng cách bỏ duplicate requests, giảm DB work, payload, memory và route refresh.

Tài liệu tham khảo:

- [Next.js Updating Data](https://nextjs.org/docs/app/getting-started/updating-data)
- [Next.js Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
- [Vercel Functions](https://vercel.com/docs/functions)
- [Vercel Fluid Compute Pricing](https://vercel.com/docs/functions/usage-and-pricing)

## 7. Kế hoạch triển khai theo phase

### Phase 0 — Safety net và baseline

Mục tiêu: khóa hành vi hiện tại trước khi di chuyển kiến trúc.

Tasks:

- [ ] Chốt authorization/visibility matrix với product owner.
- [ ] Thêm characterization tests cho các P0.
- [ ] Thêm CI chạy lint, typecheck, unit, integration, E2E, build và migration check.
- [ ] Tạo staging DB có dữ liệu đại diện.
- [ ] Snapshot/backup và rehearsal restore.
- [ ] Thu baseline Vercel/DB/client metrics.
- [ ] Thiết lập feature flags cho query, realtime, cache và upload flow mới.
- [ ] Thêm structured logging có request ID, actor ID, order ID, command và duration.
- [ ] Chặn demo seed trong production.

Gate:

- Security characterization tests tồn tại và fail đúng trên implementation cũ.
- Có rollback plan và backup restore đã được kiểm tra.
- Có baseline để so sánh trước/sau.

### Phase 1 — Identity và authorization kernel

Tasks:

- [ ] Tạo typed `Actor` và request-memoized `getCurrentActor()`.
- [ ] Thêm `authzVersion/sessionVersion`.
- [ ] Fix role-null/inactive/session revoke.
- [ ] Fail closed khi không đọc được authz store cho mutation.
- [ ] Tạo `buildOrderVisibilityWhere(actor)`.
- [ ] Tạo order command authorization matrix.
- [ ] Tách permissions đang nhập nhằng.
- [ ] Tách user admin commands và bảo vệ last admin/system role.
- [ ] Test actor × command × ownership × state.

Gate:

- Không còn stale permission sau active/role/password change.
- Mọi command unauthorized trả typed denial.
- List, detail và dashboard dùng cùng visibility contract.

### Phase 2 — Order domain, command và schema expansion

Tasks:

- [ ] Tách pure order/payment state machine khỏi presentation.
- [ ] Tách `createOrder`, `updateBasicInfo`, `transitionOrder`, `updatePayment`, `assignDriver`, `updateDeliveryInfo`, `softDeleteOrder`.
- [ ] Thêm `Order.version`.
- [ ] Thêm `Order.deliveredAt`.
- [ ] Thêm `deletedAt/deletedById`.
- [ ] Tạo immutable audit snapshot hoặc audit event table.
- [ ] Thêm idempotency/mutation ID.
- [ ] Thêm outbox fields/table.
- [ ] Re-read và conditional update trong transaction.
- [ ] Backfill `deliveredAt` từ status log.
- [ ] Dual-write trong giai đoạn chuyển đổi.

Gate:

- Concurrent mutation test không còn silent lost update.
- Audit delete vẫn tồn tại sau soft delete.
- Payment/order invariants pass toàn bộ matrix test.

### Phase 3 — Read model, pagination và dashboard

Tasks:

- [ ] Tạo Zod schema cho order filters và clamp page size.
- [ ] Tạo timezone helper Asia/Ho_Chi_Minh dùng half-open interval.
- [ ] Tạo `getOrdersPage` với composite cursor.
- [ ] Tất cả filter/visibility chạy trước pagination.
- [ ] Initial page render từ Server Component.
- [ ] Thin GET adapter cho cursor load-more.
- [ ] Client append một page, không cumulative refetch.
- [ ] Tạo permission-aware list/detail DTO.
- [ ] Dashboard aggregate còn 1 query + recent orders 1 query.
- [ ] Paginate audit, users và large histories.
- [ ] Shadow-compare query cũ/mới theo ID và thứ tự.
- [ ] Chạy `EXPLAIN (ANALYZE, BUFFERS)` trước khi thêm index.

Index candidates cần đo trước khi áp dụng:

- `(createdAt DESC, id DESC)` cho order cursor.
- `(createdById, createdAt DESC, id DESC)`.
- `(deliveryPersonId, createdAt DESC, id DESC)`.
- `(orderId, photoType)` cho photo requirements.
- `(createdAt DESC, id DESC)` cho audit.
- `pg_trgm` cho customer search nếu workload xác nhận cần.

Gate:

- Không duplicate/missing row trong mọi tổ hợp filter.
- Scroll và back-navigation không regression.
- Dashboard tối đa 2–3 DB statements.
- Page payload giảm so với baseline.

### Phase 4 — Unified client cache và realtime

Tasks:

- [ ] Một notification provider/query cache duy nhất.
- [ ] Navbar, page và Toast dùng cùng source of truth.
- [ ] Initial notification summary hydrate từ server.
- [ ] Load-more/reconcile dùng GET cursor.
- [ ] Mark-read dùng Server Action/mutation adapter.
- [ ] Tạo versioned event envelope.
- [ ] Dedupe event theo `eventId`.
- [ ] Patch cache hoặc targeted invalidate.
- [ ] Loại automatic `router.refresh()`/hard reload.
- [ ] Dirty-form event buffering và conflict banner.
- [ ] Reconnect state machine với exponential backoff + jitter.
- [ ] Pause khi offline/hidden; reconcile khi reconnect/visible.
- [ ] Dừng retry với `401/403`.
- [ ] Bước trung gian dùng Supabase HTTP/batch broadcast với timeout.
- [ ] Đưa durable delivery sang outbox worker.

Gate:

- Realtime down không làm mất notification hoặc stale vô thời hạn.
- Không query storm khi một order thay đổi.
- Không mất input đang nhập.
- Badge, Toast và notification page luôn nhất quán.
- Mutation latency không phụ thuộc recipient count.

### Phase 5 — Direct upload và storage consistency

Target flow:

1. Client xin signed upload target sau authorization.
2. Nén ảnh theo queue concurrency 1–2.
3. Browser upload trực tiếp Supabase.
4. Finalize action verify object metadata.
5. Transaction ghi photo, audit và state.
6. Cleanup job xóa temp/orphan object.

Tasks:

- [ ] Lưu object key thay cho public URL.
- [ ] Temp prefix và lifecycle state `PENDING/READY/DELETE_PENDING`.
- [ ] File count/per-file/total-byte limits.
- [ ] Upload progress và retry theo file.
- [ ] Idempotent finalize.
- [ ] Cleanup `ObjectURL`, `ImageBitmap`, canvas và camera stream.
- [ ] Private bucket + signed read URLs.
- [ ] Bulk cleanup bằng exact object paths.
- [ ] Khóa delete evidence theo payment/order state.
- [ ] Failure injection cho storage upload/delete/finalize.

Gate:

- Upload bytes qua Vercel gần bằng 0.
- Không order `AWAIT_APPROVAL` thiếu proof.
- Không broken DB record hoặc orphan object sau failure tests.
- UX có progress, retry và partial failure rõ ràng.

Tài liệu tham khảo:

- [Supabase signed upload](https://supabase.com/docs/reference/javascript/file-buckets-uploadtosignedurl)
- [Supabase Broadcast](https://supabase.com/docs/guides/realtime/broadcast)

### Phase 6 — Public tracking và edge protection

Tasks:

- [ ] Opaque revocable token table.
- [ ] Expiry dựa trên `deliveredAt`.
- [ ] Private signed photo reads.
- [ ] Server-render initial tracking data.
- [ ] Xóa public API nếu không có external consumer; giữ thin adapter nếu có contract ngoài.
- [ ] Tách read-only lightweight gallery.
- [ ] Canonical `APP_URL` và security headers.
- [ ] Distributed/WAF rate limiting.
- [ ] Không ghi raw bearer token vào analytics/referrer.
- [ ] Turnstile init và retry flow ổn định.

Gate:

- Một server invocation cho public tracking page.
- Link có thể revoke và expiry không thay đổi do post-delivery edit.
- Photo không còn public vĩnh viễn ngoài tracking policy.

### Phase 7 — Cleanup và contract migration

Tasks:

- [ ] Backfill và bỏ notification legacy read graph.
- [ ] Drop legacy columns/index chỉ sau observation window.
- [ ] Xóa dead delivery queries.
- [x] Xóa residue `lastActiveCheck` và cơ chế refresh timestamp cũ; dùng `sessionVersion` làm nguồn thu hồi duy nhất.
- [ ] Split `sla/pure.ts` và `sla/server.ts`.
- [ ] Thêm `server-only` vào toàn bộ server entry.
- [ ] Enforce module boundary/cycle check.
- [ ] Tách các component lớn thành UI/hook nhỏ.
- [ ] Xóa dependency không dùng.
- [ ] Chuyển Prisma config sang `prisma.config.ts`.
- [ ] Đưa ESLint về zero và giữ làm CI gate.
- [ ] Thêm ADR cho authorization, pagination, outbox và upload architecture.

Gate:

- Không còn dependency ngược `shared/modules → app`.
- Không client import module có Prisma/secret.
- Không còn dead compatibility code sau observation window.

## 8. Test matrix bắt buộc

### Authorization

- Active → inactive.
- Role A → role B.
- Role → null.
- Password reset/session revoke.
- Actor thiếu permission gọi từng command.
- Sai ownership/row scope.
- SELF_PICKUP transitions.
- Driver claim và reassign.
- Sales edit order ngoài scope.
- Last admin/system role protection.

### Order concurrency và state machine

- Hai status transition đồng thời.
- Status và payment update đồng thời.
- Proof bị xóa trong lúc approve payment.
- Retry cùng idempotency key.
- Version conflict và UI resolution.
- Soft delete trong lúc mutation khác đang chạy.

### Pagination và query

- Các row có cùng `createdAt`.
- Insert giữa hai page.
- Mọi filter đơn và tổ hợp filter.
- Invalid cursor/page size.
- Timezone boundary 00:00 Asia/Ho_Chi_Minh.
- Không duplicate/missing.
- Visibility theo từng role.

### Notification và realtime

- Initial fetch và realtime đến theo mọi thứ tự.
- Duplicate event.
- Mark-all cùng lúc có notification mới.
- Rollback mutation.
- Reconnect sau mất mạng.
- Token 401/403/5xx.
- Tab hidden/visible.
- Outbox retry không duplicate.

### Upload/storage

- Một file, nhiều file và vượt tổng size.
- Concurrent selection/drop/paste.
- Upload partial failure.
- Finalize retry.
- DB failure sau upload.
- Storage delete failure.
- Unmount khi camera đang mở.
- Object URL/ImageBitmap cleanup.
- Không xóa evidence sau terminal state nếu không đủ quyền.

### Public tracking

- Token hợp lệ, sai, revoked và expired.
- Post-delivery edit không kéo dài expiry.
- Signed URL expiry/refresh.
- Storage/API failure.
- PII/photo scope.

### UX/E2E

- Không mất input khi realtime event đến.
- Không mất scroll sau load-more/back navigation.
- Pending/error/retry rõ ràng.
- Notification badge/page/toast đồng bộ.
- Keyboard/axe cho modal, gallery, Navbar và form.
- E2E cho admin, sales, coordinator, delivery và accountant.

## 9. Performance và acceptance targets

| Metric | Target |
|---|---:|
| Dashboard DB statements | ≤ 2–3/request |
| Orders load-more | Đúng 1 page/request |
| Cumulative refetch | 0 |
| Automatic full-route realtime refresh | 0 |
| Notification source of truth | 1 |
| Duplicate initial notification fetch | 0 |
| Mutation latency theo recipient count | Không tăng tuyến tính |
| Public tracking server invocation | 1 |
| Upload bytes qua Vercel | Gần 0 |
| Silent lost update | 0 |
| Unauthorized mutation | 0 |
| Duplicate notification event do retry | 0 |
| Broken photo record/orphan không cleanup | 0 |
| ESLint errors | 0 |

Ngoài target tuyệt đối, phải theo dõi:

- Function p50/p95/p99 duration và memory.
- DB query count/time/request.
- RSC payload và client bundle theo route.
- Realtime delivery lag, reconnect rate và fanout count.
- Conflict rate.
- Orphan upload count.
- Notification delivery lag.
- Core Web Vitals và route error rate.

## 10. UX invariants

Mọi phase phải bảo toàn các điều kiện sau:

- Không mất input chưa lưu.
- Không tự nhảy scroll hoặc chèn row mới vào giữa khi user đang đọc.
- Không hiển thị false-empty do pagination.
- Mutation luôn có pending, success, conflict và retry feedback rõ ràng.
- Realtime chỉ là tín hiệu tối ưu; database/inbox vẫn là source of truth.
- Mất realtime không làm dữ liệu stale vô hạn.
- Upload có progress và retry, không báo thành công khi finalize chưa hoàn tất.
- Back navigation giữ filter, loaded pages và vị trí scroll.
- Public tracking có first paint server-rendered và error/retry hợp lý.

## 11. Trade-offs được chấp nhận

| Thay đổi | Đánh đổi | Cách kiểm soát |
|---|---|---|
| Optimistic concurrency | User có thể gặp conflict | Hiển thị conflict thay vì silent overwrite |
| Outbox realtime | Notification có thể eventual trong thời gian ngắn | Durable retry, inbox là source of truth |
| Direct upload | Có thể phát sinh orphan object | Temp prefix, idempotent finalize, cleanup job |
| Private signed photo URL | URL hết hạn | Client refresh signed URL khi cần |
| Soft delete | Tăng storage | Retention policy và background purge |
| Client query cache | Tăng bundle/complexity | Chỉ scope trong dashboard và interactive data |
| Permission-aware DTO | Nhiều DTO hơn | Rõ contract và tránh rò dữ liệu |

## 12. Rollout và rollback

Không thực hiện big-bang cutover.

Quy trình cho mỗi vertical slice:

1. Expand schema/backward-compatible code.
2. Backfill dữ liệu.
3. Dual-write hoặc shadow-read.
4. So sánh old/new result và metrics.
5. Feature flag cho nhóm internal/canary.
6. Tăng dần traffic theo role/user.
7. Giữ đường rollback không destructive.
8. Quan sát ít nhất một chu kỳ vận hành ổn định.
9. Contract: xóa implementation/cột/index cũ.

Không drop column, hard-delete dữ liệu hoặc xóa compatibility path trong cùng deployment với cutover đầu tiên.

## 13. Thứ tự thực hiện bắt buộc

1. Session revoke và unauthorized order mutations.
2. Row/data visibility và permission-aware DTO.
3. Pagination correctness, timezone và calendar guard.
4. Concurrency, audit và schema expansion.
5. Read-path/dashboard performance.
6. Unified notification cache và realtime reconciliation.
7. Outbox/batch realtime.
8. Direct upload và private storage.
9. Public tracking hardening.
10. Cleanup, dependency boundary và legacy contract removal.

Không nên bắt đầu bằng di chuyển file hoặc đổi tên thư mục. Correctness và security tests phải được khóa trước; sau đó mới mechanical refactor.

## 14. Definition of done

Đợt refactor chỉ được xem là hoàn tất khi:

- Tất cả P0 đã có regression test và được đóng.
- Không còn stale permission sau revoke.
- Không có unauthorized mutation hoặc data visibility mismatch.
- Không còn lost update, false-empty pagination hoặc delete-audit loss.
- Dashboard/load-more/realtime đạt các performance targets.
- Notification có một source of truth và durable reconciliation.
- Upload không đi xuyên Vercel và failure path không làm sai business state.
- Public tracking có revocation, expiry đúng và private photo access.
- CI bắt buộc chạy lint, typecheck, unit, integration, E2E, build và migration check.
- Mọi schema migration đã rehearsal trên staging và có rollback.
- Implementation cũ chỉ bị xóa sau observation window ổn định.
