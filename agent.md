# Track Order Status App — Hướng dẫn kỹ thuật và bảo trì

**Ngày rà soát tài liệu:** 10/09/2026. **Đối tượng:** lập trình viên và người bảo trì tiếp nhận dự án.

Hướng dẫn cài đặt, biến môi trường, triển khai nằm trong [README.md](README.md). Tài liệu này không thay thế biên bản nghiệm thu; chưa xác nhận CI hoặc production đã hoạt động.

Tài liệu này mô tả trạng thái source code hiện tại để developer hoặc coding agent tiếp tục bảo trì an toàn. Khi tài liệu cũ mâu thuẫn với code, ưu tiên `prisma/schema.prisma`, migration mới nhất, state machine và implementation hiện tại.

**Khi nhận việc:** Mở [bản đồ repo theo nhiệm vụ](docs/repo-map.md), chọn dòng khớp với yêu cầu rồi đọc file xử lý và test được dẫn ở đó. Chỉ mở rộng sang module khác khi thay đổi ảnh hưởng tới module đó.

## 1. Tổng quan hệ thống

Đây là modular monolith chạy trên Next.js App Router. Chức năng chính:

- Quản lý đơn hàng, SLA, giao hàng, thanh toán và ảnh minh chứng.
- Đăng nhập credentials, session JWT có thể thu hồi và RBAC theo permission.
- Phân vùng dữ liệu đơn hàng theo actor/role.
- Audit log và notification inbox bền vững.
- Supabase Realtime cho tín hiệu cập nhật nhanh và Web Push qua durable outbox.
- Link tracking công khai có thể thu hồi, giới hạn tốc độ và tự hết hạn.
- Quản lý user, role, phương tiện, lịch nghỉ và cấu hình ngày/giờ làm việc.
- Thanh toán tự động qua provider, đối soát, hàng chờ duyệt và ảnh xác nhận thanh toán.
- Dashboard dung lượng và worker dọn dữ liệu; hướng dẫn sử dụng theo nhóm người dùng.

Stack hiện tại: Next.js 16, React 19, TypeScript, Prisma 6, PostgreSQL/Supabase, Auth.js/NextAuth 5 beta, Zod, Vitest và ESLint.

## 2. Hướng phụ thuộc

```text
src/app (route, page, route handler, UI composition)
    ↓
public module adapter (actions.ts, queries.ts)
    ↓
application command/query
    ↓
application sử dụng domain rule và authorization policy
application gọi infrastructure (Prisma, Auth, Supabase, logging, rate limit)
```

Các quy tắc bắt buộc:

1. `src/app/` chỉ gọi contract công khai của module; không import sâu từ `application/` hoặc `commands/`.
2. `domain/` phải giữ thuần, không phụ thuộc React, Next.js, Prisma client, Supabase hoặc session.
3. Command/query trong `application/` điều phối use case và là server-only; public Server Action chỉ là adapter mỏng.
4. Chỉ adapter public có `"use server"`, và file Server Action chỉ export async function.
5. `src/shared/` không import ngược từ `src/app/`.
6. Client Component không được import Prisma, Supabase admin hoặc utility server-only.
7. Ẩn nút trên UI không phải kiểm tra bảo mật. Mọi read/mutation phải áp actor, permission và row visibility phía server.
8. Dùng `authorizeBusinessAction` và registry tại `src/lib/authorization/` cho chính sách nghiệp vụ mới; không rải kiểm tra permission/role trực tiếp ở UI hoặc command.
9. Chạy `npm run lint:boundaries` sau khi thay đổi import hoặc phân quyền. Script kiểm tra cycle và giới hạn nơi truy cập permission; các ngoại lệ đang có trong script không phải khuôn mẫu để mở rộng logic cũ.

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
    payments/                # Intent, provider, webhook, đối soát, evidence và worker
    storage-management/      # Metrics, cleanup run/item và worker
    vehicles/                # Quản lý phương tiện
    help/                    # Nội dung hướng dẫn theo đối tượng
  infrastructure/            # DB, Auth, request context, logger, CSP, rate limit
  lib/                       # Supabase client, crypto và authorization kernel
    authorization/           # Business action, policy registry, scope, capability
  permissions/               # Registry mã quyền dùng thống nhất
  shared/                    # Component, context, hook và utility dùng chung
  __tests__/                 # Test domain, security, authorization và query
docs/                        # Hướng dẫn kỹ thuật, cấu hình và SQL cron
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

- Nguồn chính sách hiện tại là `src/lib/authorization/business-actions.ts`, `business-policy-registry.server.ts`, `authorize-business-action.server.ts` và `scopes/order-scope.server.ts`.
- `src/modules/authz/policies/orderVisibility.ts` là adapter tương thích: `buildOrderVisibilityWhere` chuyển sang scope resolver mới. `canActorAccessOrder` còn giữ nhánh theo role để bảo toàn hành vi cũ; không dùng để định nghĩa policy mới.
- Scope được giải theo hành động. List có thể cho thấy đơn chưa gán để phục vụ hàng chờ giao hàng; quyền thấy ở list không mặc nhiên cấp quyền mở detail.
- UI lấy capability để hiển thị thao tác, nhưng command vẫn phải kiểm tra lại actor và context từ database.
- Query danh sách dùng cursor ổn định theo `(createdAt, id)`; áp scope và filter trong Prisma trước phân trang. Khi sửa dashboard/audit/tracking, kiểm tra policy và các test tương ứng, không suy diễn chỉ từ tên role.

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
- Xóa thủ công bị chặn nếu có allocation, evidence, review hoặc quyết định tài chính được kiểm tra trong `deleteOrder.ts`; provider request phải ở trạng thái `CANCELLED`. Không bỏ các chặn này khi sửa giao diện hoặc xử lý lỗi FK.
- Auto cleanup dùng quy trình riêng, xem mục quản lý dung lượng bên dưới; không suy ra rằng các chặn xóa thủ công cũng áp dụng cho cleanup.

### Upload ảnh

- Bucket Supabase bắt buộc tên `photos`. Hỗ trợ public (URL cố định dùng CDN) và private (signed URL). Public URL không bị thu hồi cùng tracking token; không áp cấu hình public của `photos` sang bucket chứng từ payment.
- Flow: client xin signed upload ticket → browser upload trực tiếp → server xác minh object/path/metadata → transaction tạo `DeliveryPhoto`.
- MIME được chấp nhận: JPEG, PNG, WebP và HEIC. Giới hạn ticket hiện tại là 5 MB mỗi ảnh; tối đa 10 ảnh trong một lần finalize.
- Storage path do server tạo theo `orders/{orderId}/{photoType}/{actorId}-{uuid}.{ext}`. Không cho client tự chọn path.
- `DeliveryPhoto.filePath` là storage key unique, không phải public URL.
- Khi upload/finalize lỗi, client gọi discard theo best effort. Nếu browser đóng giữa luồng, cần theo dõi object mồ côi; không coi discard là bảo đảm mọi object đều được dọn.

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
- Public projection chỉ trả các field được phép và chỉ đọc/trả URL ảnh `AFTER_DELIVERY`/`RECEIPT` khi scope cho phép. URL public hoặc signed tùy cấu hình bucket.
- API/page tracking dùng distributed rate limit trong PostgreSQL.
- `TRACKING_ENCRYPTION_KEY` là biến legacy, không còn được implementation hiện tại sử dụng.

## 5. Mô hình dữ liệu cần nhớ

- RBAC: `User`, `Role`, `Permission`, `RolePermission`.
- Order: `Order`, `OrderStatusLog`, `DeliveryPhoto`, `DeliveryEpod` (direct-signature delivery snapshot; private PNG bytes in PostgreSQL, RLS-enabled, no storage URL).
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

## 7. Cấu hình và dịch vụ ngoài

Danh sách biến và lệnh cài đặt được duy trì tại [README.md](README.md) và [.env.example](.env.example), không lưu giá trị secret thật trong tài liệu.

Các điểm cần giữ khi bảo trì:

- Next.js có thể ưu tiên `.env.local`; Prisma CLI hiện nạp `dotenv/config`. Tránh để runtime và migration trỏ khác database.
- `.env.product` và các file đặt tên riêng không được npm scripts tự chọn.
- `APP_URL` đã có trong `.env.example`. Origin production bắt buộc HTTPS; xem `src/infrastructure/appOrigin.ts`.
- Browser đọc `NEXT_PUBLIC_SUPABASE_ANON_KEY`. `SUPABASE_SERVICE_ROLE_KEY` và `SUPABASE_JWT_SECRET` chỉ ở server; không đổi tên thành biến public.
- `TRACKING_ENCRYPTION_KEY` không được luồng tracking hiện tại dùng.
- Web Push, thanh toán và auto cleanup là tích hợp có cấu hình riêng, không phải điều kiện để seed demo.
- `SEED_DEMO_DATA`/`SEED_DEMO_PASSWORD` chỉ dành cho local/test. Seed bị chặn ở production và không reset mật khẩu tài khoản đã tồn tại.
- Chưa có script bootstrap production chuyên biệt: khi bàn giao database mới, phải giải quyết dữ liệu nền và admin trước nghiệm thu, không bỏ chặn seed để tạo demo.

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
- Cần backup và kiểm tra thực tế đủ các role `admin`, `sales`, `coordinator`, `delivery`, `accountant` trước rollout thay đổi authorization hoặc migration.
- SQL cron được duy trì tại [Web Push](docs/notification/supabase-web-push-cron.sql), [thanh toán](docs/payments/supabase-payment-cron.sql) và [Storage](docs/storageManagement/storage-management-supabase-cron.sql). Kiểm tra URL, secret và lịch đã tồn tại trước khi áp dụng.

## 10. Thanh toán tự động

Điểm vào công khai của module nằm tại `src/modules/payments/`; nghiệp vụ trong `application/`, quy tắc trong `domain/`, adapter bên ngoài trong `providers/`.

- `PaymentIntent` biểu diễn yêu cầu thanh toán; `PaymentProviderRequest` theo dõi yêu cầu với provider.
- `WebhookInbox`, `BankTransaction` và `ProviderTransactionIdentifier` lưu dữ liệu nhận/định danh giao dịch; giữ cơ chế chống xử lý trùng khi sửa webhook hoặc worker.
- `PaymentAllocation` lưu phân bổ; `PaymentReviewCase` phục vụ hàng chờ; `PaymentAuditEvent` lưu vết. Không chỉ sửa `Order.paymentStatus` rồi bỏ qua các bản ghi liên quan.
- Evidence gồm submission, file và upload ticket; token công khai và scope phải được xác minh trước khi đọc/ghi.
- payOS là provider mặc định, SePay là adapter dự phòng. Credential và xác minh webhook nằm phía server.
- `resolvePaymentFeatures` trong `config.ts` kết hợp flag môi trường và database: tự duyệt cần bật feature, webhook ingest, auto approval ở cả hai nơi và tắt shadow mode. Evidence cũng cần bật ở cả hai nơi.
- Không bật tất cả flag chỉ để xử lý một lỗi cấu hình. Test thay đổi bằng fixture/provider mock trước, rồi nghiệm thu tích hợp ở staging.

Worker API nằm dưới `/api/internal/payments/`: `process`, `provision`, `reconcile`, `retention` và `health`. Dùng Bearer `PAYMENT_WORKER_SECRET`. Health trả trạng thái qua GET; cron cấu hình theo SQL đã liên kết ở mục 9.

Khi sửa thanh toán, chạy các test liên quan trong module, test route webhook, test chuyển trạng thái đơn/thanh toán và `npm run ci` trước khi bàn giao thay đổi.

## 11. Quản lý dung lượng và auto cleanup

Nguồn triển khai: `src/modules/storage-management/`; dữ liệu theo dõi gồm `StorageManagementState`, `StorageCleanupRun`, `StorageCleanupItem`. Dashboard yêu cầu quyền `system_setting:view_manage`; endpoint `/api/internal/storage/maintenance` dùng Bearer `CRON_SECRET`.

Các hằng số hiện tại trong `constants.ts`:

- Mốc dung lượng dùng trong tính toán: database 500.000.000 byte, Storage 1.000.000.000 byte. Đây là cấu hình trong source, không phải xác nhận hạn mức dịch vụ thực tế của tài khoản.
- Cảnh báo từ 80%, ngưỡng kích hoạt cleanup từ 90%.
- Chọn tối đa 200 đơn cho một run; mốc giữ đơn hiện là 30 ngày tính theo `createdAt` cho cả đơn hủy và đơn khác.
- Ngày run tính theo `Asia/Ho_Chi_Minh`; có lease và retry thao tác Storage.

**Điểm phải xác nhận trước khi bật:** bộ chọn hiện không giới hạn chỉ đơn đã giao; đơn đủ tuổi có thể được chọn dù còn đang xử lý. Cleanup có thể xóa allocation, evidence, review, provider request và intent liên quan, đồng thời tách tham chiếu audit. Đây là luồng khác với xóa thủ công có chặn hoạt động tài chính.

Giữ `STORAGE_AUTO_CLEANUP_ENABLED=false` đến khi đơn vị tiếp nhận xác nhận chính sách lưu giữ, backup và kết quả thử trên staging. Khi tắt, worker dừng tạo/xử lý cleanup nhưng vẫn có thể cập nhật metrics. Khi sửa cleanup, kiểm tra cả trạng thái database lẫn object Storage và khả năng tiếp tục sau lỗi.

## 12. Quy trình tiếp nhận và cập nhật tài liệu

1. Ghi commit SHA thực giao, môi trường và các thay đổi chưa commit; không coi tên thư mục hoặc version package là bằng chứng phiên bản triển khai.
2. Thực hiện cài đặt theo README trên môi trường riêng. Ghi kết quả CI và kiểm tra tích hợp, không đánh dấu đạt chỉ vì đọc source.
3. Xác nhận admin, biến môi trường, cron, feature flag và backup theo [README](README.md) và [tài liệu kỹ thuật](docs/technical-guide.md).
4. Với mỗi thay đổi schema/phân quyền/thanh toán/cleanup, cập nhật mục tương ứng trong tài liệu cùng thay đổi code.
5. Nếu triển khai gặp lỗi, chỉ quay lại bản ứng dụng khi tương thích schema hiện tại. Migration không tự rollback cùng ứng dụng; phục hồi database phải theo phương án đã kiểm thử.

Phạm vi lần rà soát tài liệu này: đối chiếu source, đường dẫn và lệnh được mô tả. Chưa chạy CI, triển khai production, thử khôi phục hoặc chuyển quyền tài sản trong lần rà soát này. Các kết quả đó phải được ghi nhận riêng trong biên bản bàn giao.
