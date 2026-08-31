# Đánh giá cản trở khi refactor RBAC từ single-role sang multi-role

- **Dự án:** Track Order Status App
- **Ngày khảo sát:** 2026-08-31
- **Baseline mã nguồn:** `3fe7f24` (`main`)
- **Trạng thái tài liệu:** Readiness assessment — chưa phải đặc tả implementation cuối cùng
- **Quyết định hiện tại:** **Không bật khả năng gán role thứ hai trước khi hoàn thành các rollout gate trong mục 14.**

---

## 1. Mục đích

Tài liệu này ghi lại toàn bộ cản trở đã xác định khi chuyển mô hình phân quyền hiện tại từ:

```text
User -> một Role -> nhiều Permission
```

sang:

```text
User -> nhiều UserRole -> nhiều Role -> nhiều Permission
```

Phạm vi không dừng ở thay đổi schema. Role đơn hiện là giả định xuyên suốt authentication, session/JWT, row-level authorization, order mutation, UI, notification, Realtime, Web Push, quản trị admin và test. Nếu chỉ thêm bảng `UserRole` rồi hợp nhất permission, hệ thống sẽ xuất hiện cả **leo thang đặc quyền** lẫn **từ chối quyền sai**.

Tài liệu phục vụ bốn mục tiêu:

1. Xác định những quyết định nghiệp vụ phải chốt trước khi code.
2. Liệt kê các phụ thuộc kỹ thuật và xung đột đang tồn tại.
3. Đề xuất thứ tự refactor để không mở cửa sổ bảo mật trong quá trình chuyển đổi.
4. Đưa ra tiêu chí nghiệm thu, test matrix, rollout và rollback cụ thể.

## 2. Phạm vi khảo sát và nguồn sự thật

Khảo sát được thực hiện trên:

- Prisma schema, seed và toàn bộ migration liên quan RBAC/revocation/Realtime.
- Actor, guard, credentials auth, JWT/session claims và dashboard layout.
- Order list/detail/dashboard/audit/tracking và các command ghi dữ liệu.
- Payment operations có sử dụng actor permissions hoặc order scope.
- User/role management và invariant admin.
- Notification recipient, presentation, inbox, Realtime và Web Push outbox.
- UI quản lý user/role, navbar và capability rendering.
- Test authorization, characterization, query, notification và session revocation.

Kết quả tìm kiếm tại baseline:

- Có **35 file** source/schema/migration/test tham chiếu trực tiếp giả định `roleId`, `roleSlug`, `user.role`, `actor.role` hoặc token role đơn.
- Có **54 file** gọi hoặc định nghĩa permission/guard/order visibility.

Thứ tự ưu tiên nguồn sự thật:

1. `prisma/schema.prisma` và migration mới nhất.
2. Server-side authorization implementation hiện tại.
3. Domain state machine và test đang chạy.
4. Tài liệu cũ chỉ dùng tham khảo; một số tài liệu refactor/security đã lệch so với code hiện tại.

## 3. Kết luận điều hành

### 3.1. Kết luận chính

Multi-role **không thể được triển khai an toàn bằng phép hợp permission đơn thuần**. Lỗi nền tảng nằm ở việc policy hiện tại coi actor là một tập permission phẳng, sau đó dùng một scope khác để quyết định row access. Khi có nhiều role, permission của role A có thể ghép với phạm vi của role B dù không role nào độc lập cho phép hành động đó.

Ví dụ đã được xác nhận bằng policy probe:

| Tổ hợp | Permission lấy từ | Scope lấy từ | Kết quả sai hiện tại |
|---|---|---|---|
| Sales + Accountant | Sales: `order:update:basic` | Accountant: `order:view:entire` | Sửa thông tin cơ bản của mọi đơn |
| Sales + Accountant | Sales: `payment:update` | Accountant: `order:view:entire` | Cập nhật payment của mọi đơn |
| Sales + Accountant | Sales: `order:view:detail:public` | Accountant: `order:view:entire` | Tạo/thu hồi public tracking link của mọi đơn |
| Delivery + Accountant | Delivery: `order:update:delivery` | Accountant: `order:view:entire` | Cập nhật/phân công giao hàng trên mọi đơn |
| Delivery + Accountant | Delivery: `order:update:status` | Accountant: `order:view:entire` | Đổi trạng thái mọi đơn |

### 3.2. Những điều phải đúng sau refactor

1. **Read visibility:** hợp các scope hợp lệ của từng role bằng OR.
2. **Sensitive mutation:** phải tồn tại ít nhất một role grant tự thỏa cả permission và row scope.
3. **Field projection:** chỉ hợp field grants của những role thực sự match row đang đọc.
4. **Admin protection:** dựa trên membership/capability thực, không dựa trên một `roleSlug` đại diện.
5. **Revocation:** role/permission bị thu hồi phải chặn request mới, Realtime, Web Push và mutation nhạy cảm đang ở cửa sổ commit.
6. **Policy parity:** list, detail, dashboard, audit, notification và mutation phải dùng cùng authorization engine hoặc cùng decision contract.

### 3.3. Obstacle register tóm tắt

| Nhóm | Số lượng | Nội dung |
|---|---:|---|
| P0 | 8 | Composition, scope vocabulary, roleSlug, policy parity, unassigned mutation, transition, field projection, separation of duties |
| P1 | 15 | Audit, driver eligibility, tracking, photo, notification, revocation, admin invariant, session, migration, audit provenance |
| P2 | 7 | Hiệu năng, UI/UX, count semantics, display role, registry drift, test debt, invalidation fan-out |

P0 là blocker trước role thứ hai; P1 là blocker trước production rollout; P2 phải có owner và budget rõ ràng, dù một số có thể hoàn tất sau internal pilot.

## 4. Mô hình hiện tại và điểm phụ thuộc

### 4.1. Data model hiện tại

`User` giữ một FK nullable `roleId` và relation `role`; `Role` có nhiều `RolePermission`:

- `prisma/schema.prisma:207-241`
- `prisma/schema.prisma:244-279`

`Actor`, NextAuth `User`, `Session`, `JWT` và credentials result đều mang:

```ts
roleId: number | null;
roleSlug: string | null;
permissions: string[];
```

Các điểm chính:

- `src/modules/authz/domain/actor.ts:1-12`
- `src/modules/authz/server/getCurrentActor.ts:15-54`
- `src/infrastructure/credentialsAuth.ts:31-44, 123-142`
- `src/infrastructure/sessionClaims.ts:4-53`
- `src/infrastructure/auth.ts:42-129`
- `src/types/next-auth.d.ts:4-46`

### 4.2. Luồng authorization hiện tại

```text
Credentials login
  -> load User.role.rolePermissions
  -> JWT roleId/roleSlug/permissions
  -> auth() refresh lại User.role từ DB
  -> getCurrentActor() tiếp tục load User.role từ DB
  -> guard kiểm tra permission phẳng
  -> order policy kiểm tra row scope
  -> query/command thực thi
```

Điểm tốt cần giữ:

- Guard server fail-closed trong `src/modules/authz/server/guards.ts`.
- Actor nhạy cảm được đọc mới từ DB, không chỉ tin JWT.
- `sessionVersion` tách khỏi `authorizationVersion`.
- Realtime RLS kiểm tra cả hai version trong migration `20260826100000_separate_authorization_version` và policy mới nhất.
- Notification inbox/outbox được ghi trong business transaction và có dedupe key.

Những nền tảng này giúp migration khả thi, nhưng kiểu dữ liệu và policy phía trên chúng vẫn đang gắn với role đơn.

## 5. Quyết định nghiệp vụ chưa được định nghĩa

Đây là cản trở cấp thiết kế. Không nên bắt đầu migration production trước khi có câu trả lời chính thức.

| ID | Câu hỏi cần chốt | Mặc định khuyến nghị | Rủi ro nếu bỏ ngỏ |
|---|---|---|---|
| BIZ-01 | Multi-role có nghĩa là hợp toàn bộ quyền hay chọn một “active role”? | Hợp role grants phía server; không dùng active role làm ranh giới bảo mật | Active role chỉ đổi UI và dễ bị bypass qua API |
| BIZ-02 | Scope của role nằm ở đâu? | Scope là dữ liệu/contract rõ ràng của role grant, không suy từ action permission | Custom role không thể có semantics nhất quán |
| BIZ-03 | Permission và scope khác role có được cộng chéo? | Không đối với mutation nhạy cảm | Tạo privilege amplification |
| BIZ-04 | Admin có được kiêm role khác? | Cho phép về dữ liệu nhưng coi admin là system role đặc biệt; UI cảnh báo role phụ là dư thừa | Mất invariant admin hoặc khó hiểu audit |
| BIZ-05 | Có role loại trừ lẫn nhau không? | Định nghĩa constraint cho các tổ hợp vi phạm separation of duties | Một user vừa tạo/chỉnh payment vừa tự approve/reconcile |
| BIZ-06 | “Driver” là role, permission hay thuộc tính nhân sự? | Capability/eligibility riêng, không dùng `order:update:delivery` | Admin/Coordinator bị đưa vào danh sách tài xế |
| BIZ-07 | User active nhưng không có role có được đăng nhập? | Đăng nhập được nhưng không vào dashboard nghiệp vụ, hoặc giữ hành vi khóa hiện tại; phải chọn một | Auth/session/UI có hành vi mâu thuẫn |
| BIZ-08 | Có cần primary/display role không? | Chỉ dùng cho hiển thị; không tham gia authorization | `roleSlug` đại diện vô tình trở thành policy |
| BIZ-09 | Khi gỡ role, notification cũ còn được xem đến mức nào? | Giữ audit/inbox nhưng render lại theo quyền hiện tại; cấm push payload cũ | Lộ nội dung đã được snapshot trước revocation |
| BIZ-10 | Có hỗ trợ explicit deny không? | Không trong phase đầu; dùng allow-only + role combination constraints | Deny precedence làm policy khó dự đoán và test |
| BIZ-11 | Ai được gán/gỡ từng role nhạy cảm? | Role management policy riêng, không chỉ `user:update` | Người quản lý user có thể tự mở rộng đặc quyền |
| BIZ-12 | Audit phải theo scope đơn hay global? | Theo cùng order visibility, trừ capability audit-global riêng | Sales/Delivery xem log ngoài phạm vi |

### 5.1. Separation of duties cần xem xét

Các tổ hợp sau cần quyết định allow, cảnh báo hay cấm:

- `sales + accountant`: cùng người có thể tạo/chỉnh payment và approve/reconcile.
- `delivery + accountant`: quyền giao hàng kết hợp dữ liệu tài chính toàn hệ thống.
- `role manager + user manager`: có thể tạo role mạnh rồi tự/chéo gán role.
- `payment settings update + payment reconcile/approve`: thay cấu hình rồi tự xử lý giao dịch.
- `admin + bất kỳ role`: không tăng effective permissions nhưng ảnh hưởng UI, audit và last-admin invariant.

Nếu nghiệp vụ cho phép các tổ hợp này, audit phải ghi được **role grant nào** đã cấp phép cho từng mutation.

## 6. Blocker P0 — phải xử lý trước khi cho phép role thứ hai

### MR-P0-01 — Permission và row scope bị ghép chéo role

**Bằng chứng**

- `authorizeOrderCommand()` kiểm tra `hasPermission(actor, requiredPermission)` rồi gọi `canActorAccessOrder(actor, order)`: `src/modules/authz/policies/orderCommands.ts:29-61`.
- `canActorAccessOrder()` cho toàn bộ row nếu actor có `VIEW_ENTIRE` hoặc `UPDATE_INFOR`: `src/modules/authz/policies/orderVisibility.ts:60-76`.

**Cản trở**

`actor.permissions` không giữ nguồn gốc permission. Sau khi union, engine không biết permission đến từ role nào và role đó có scope gì.

**Yêu cầu xử lý**

Actor phải giữ role grants riêng biệt:

```ts
type ActorRoleGrant = {
  roleId: number;
  roleSlug: string;
  permissions: ReadonlySet<PermissionCode>;
  scopes: ReadonlySet<ScopeCode>;
};
```

Mutation authorization phải trả về matched grant và chỉ allow khi cùng grant thỏa action + scope.

**Done khi**

- Property test chứng minh không cặp role nào mượn scope/permission của nhau.
- Authorization decision ghi `matchedRoleIds` hoặc `matchedGrantIds`.

### MR-P0-02 — Scope bị suy ra từ permission hành động

**Bằng chứng**

`buildOrderVisibilityWhere()` đang dùng:

- `order:view:entire` hoặc `order:update:infor` để xem tất cả.
- `order:create` để suy ra Sales/created-by-self scope.
- `order:update:delivery` để suy ra Delivery/assigned-or-unassigned scope.

Xem `src/modules/authz/policies/orderVisibility.ts:13-54`.

**Cản trở**

- Action permission và data scope là hai chiều độc lập nhưng đang bị trộn.
- Custom role có cùng permission nhưng không có `roleSlug` tương ứng sẽ có hành vi khác role seed.
- Việc thêm/bớt một action permission có thể vô tình thay đổi toàn bộ dữ liệu user nhìn thấy.

**Yêu cầu xử lý**

- `VIEW_ENTIRE` là scope toàn hệ thống duy nhất trong vocabulary hiện có.
- Không dùng `UPDATE_INFOR`, `CREATE`, `UPDATE_DELIVERY` làm proxy cho scope.
- Thiết kế scope rõ ràng, ví dụ `order:scope:all`, `order:scope:created`, `order:scope:assigned`, `order:scope:claimable` hoặc metadata tương đương trên role.

### MR-P0-03 — `roleSlug` vẫn quyết định bảo mật

**Bằng chứng**

- `canActorAccessOrder()` branch trực tiếp theo `sales`/`delivery`: `src/modules/authz/policies/orderVisibility.ts:70-73`.
- Dashboard raw SQL làm tương tự: `src/modules/orders/application/queries/getDashboardStats.ts:25-31`.

**Cản trở**

Một user nhiều role không có một `roleSlug` đúng duy nhất. Chọn primary role sẽ khiến kết quả policy phụ thuộc lựa chọn hiển thị; bỏ roleSlug lại làm custom role mất semantics hiện có.

**Yêu cầu xử lý**

Không còn branch bảo mật trên `actor.roleSlug`. Role slug chỉ được dùng để hiển thị hoặc nhận diện system role đặc biệt sau một helper rõ ràng như `hasSystemRole(actor, "admin")`.

### MR-P0-04 — List, detail và command không cùng semantics

**Bằng chứng**

- Delivery list thấy đơn assigned + unassigned, còn detail mode chỉ assigned: `src/modules/authz/policies/orderVisibility.ts:30-45`.
- `getOrderByIdScoped()` gọi builder không truyền `"detail"`: `src/modules/orders/application/queries/getOrderById.ts:11-22`.
- Tracking generation/revocation cũng dùng default/list scope: `src/modules/tracking/application/generateTrackingLink.ts:32-46, 87-100`.
- Dashboard aggregate dùng raw SQL riêng, recent orders dùng Prisma builder: `src/modules/orders/application/queries/getDashboardStats.ts:25-74`.

**Hậu quả**

- Counts và danh sách có thể khác nhau.
- Một row claimable có thể bị dùng như row editable.
- Policy sửa ở một nơi không tự lan sang các nơi còn lại.

**Yêu cầu xử lý**

Authorization API phải nhận intent cụ thể:

```ts
authorizeOrder(actor, order, "list" | "detail" | "claim" | "update_status" | ...)
```

Mọi Prisma/raw SQL filter phải được sinh từ cùng scope contract hoặc được differential-test với nhau.

### MR-P0-05 — Delivery có thể thao tác trên đơn chưa claim

**Bằng chứng**

Delivery được `canActorAccessOrder()` cho phép trên `deliveryPersonId === null`; status authorization dùng trực tiếp kết quả đó tại `src/modules/authz/policies/orderCommands.ts:97-141`.

**Hậu quả hiện tại**

Một Delivery có thể hủy hoặc chuyển trạng thái đơn chưa được gán cho mình nếu có permission trạng thái phù hợp.

**Yêu cầu xử lý**

- Unassigned chỉ là list/claim scope.
- Status, delivery info, photo và detail nhạy cảm phải yêu cầu assigned-to-self, trừ grant global rõ ràng.

### MR-P0-06 — Transition matrix bị nhân đôi và hợp permission phẳng

**Bằng chứng**

- UI/domain matrix: `src/modules/orders/transitions.ts:25-145`.
- Server policy: `src/modules/authz/policies/orderCommands.ts:97-141`.
- UI dùng `every()` trên toàn bộ permission union nên hai permission bắt buộc có thể đến từ hai role khác nhau.

Drift đã có: `CANCELLED -> CREATED` phía UI yêu cầu `order:create`, trong khi server còn cho `UPDATE_INFOR`/`VIEW_ENTIRE` thực hiện trong một số trường hợp.

**Yêu cầu xử lý**

- Một state machine cấu trúc duy nhất.
- Một authorization evaluator server duy nhất.
- UI nhận capability projection từ server hoặc dùng cùng pure decision function với role-grant semantics.

### MR-P0-07 — Field-level authorization chỉ ẩn UI, không project dữ liệu

**Bằng chứng**

`getOrderList()` dùng `findMany({ include: ... })` mà không có scalar `select`, trả toàn bộ cột Order và số điện thoại relation: `src/modules/orders/application/queries/getOrderList.ts:170-193`.

Danh sách được truyền vào Client Component; việc ẩn cột không xóa dữ liệu khỏi RSC/API payload. `/api/orders` cũng dùng cùng result.

**Hậu quả**

Các trường như customer name, sales note, payment, delivery address, vehicle, dispatch note hoặc phone có thể được xem qua network/devtools dù UI không render.

**Yêu cầu xử lý**

- Query select DTO tối thiểu phía server.
- Project field theo authorization decision của từng row.
- Không dùng union permission toàn actor để project một row chỉ match qua role hẹp hơn.

### MR-P0-08 — Chưa có quy tắc separation of duties

Allow-only union của nhiều role tạo ra các chuỗi tự phê duyệt có thể không phù hợp nghiệp vụ. Đây là blocker nghiệp vụ, không thể giải quyết chỉ bằng unit test.

**Done khi**

- Có bảng role-combination policy được product/security phê duyệt.
- Server validate role set khi create/update user.
- Có audit và cảnh báo cho tổ hợp nhạy cảm được phép.

## 7. Blocker P1 — phải xử lý trước rollout production

### MR-P1-01 — Audit query không áp row visibility

Trang audit chỉ yêu cầu `order_status_history:view`; query không nhận actor và trả tối đa 200 log toàn hệ thống, gồm customer name, phone và role người thay đổi:

- `src/app/(dashboard)/audit/page.tsx:16-19`
- `src/modules/audit/queries.ts:9-46`

Seed cấp audit permission cho Sales, Coordinator, Delivery và Accountant. Audit phải dùng cùng visibility engine hoặc capability audit-global riêng.

### MR-P1-02 — `order:update:delivery` đang kiêm luôn driver eligibility

`getAssignableDrivers()` chọn mọi active user có role chứa `order:update:delivery`: `src/modules/orders/application/queries/getOrderById.ts:55-73`. `assignDriver` có validation tương tự.

Coordinator và Admin cũng có permission này; multi-role sẽ làm bất kỳ user có secondary role tương ứng xuất hiện như tài xế.

Cần tách ít nhất:

- quyền thực thi giao hàng;
- quyền phân công;
- eligibility làm người giao;
- quyền sửa thông tin điều phối/vehicle nếu nghiệp vụ khác nhau.

### MR-P1-03 — Public tracking link bị ảnh hưởng bởi scope amplification

Permission tạo public link có thể đến từ Sales, trong khi scope toàn hệ thống đến từ role khác. Link hiện cấp cả payment view và payment evidence create scopes tại `src/modules/tracking/application/generateTrackingLink.ts:55-69`.

Đây là mutation tạo capability công khai nên cần policy riêng, same-grant rule và audit rõ scope được cấp.

### MR-P1-04 — Delete photo không kiểm tra lại permission theo photo type

Upload/finalize dùng `checkPhotoMutationAllowed()`, nhưng delete cho phép uploader tự xóa chỉ dựa trên row access; non-owner chỉ cần `order:delete`:

- `src/modules/orders/application/commands/photo/photoAuthorization.ts:21-60`
- `src/modules/orders/application/commands/photo/deletePhoto.ts:23-50`

Sau khi role bị thu hồi, uploader vẫn có thể xóa ảnh cũ trong một số trạng thái. Delete phải tái sử dụng photo-type authorization và scope theo action.

### MR-P1-05 — Notification recipient tự tái hiện visibility policy

`resolveNotificationRecipients()` query relation `user.role`, kiểm tra event permission và sau đó cho global nếu role có `VIEW_ENTIRE`/`UPDATE_INFOR`, hoặc user liên quan order:

- `src/modules/notifications/recipients/resolveRecipients.ts:23-102`

Cản trở:

- Chỉ đọc một role.
- Lặp lại rule visibility thay vì gọi engine chung.
- Khi đổi sang union, permission nhận event và visibility có thể đến từ hai role khác nhau.
- Claimable/unassigned semantics không đồng bộ order list.

Recipient resolver phải nhận cùng authorization decision theo event/order snapshot.

### MR-P1-06 — Notification presentation có thể lộ field qua permission role khác

Presentation dùng toàn bộ `viewerPermissions`; có `order:create` thì title chứa customer name:

- `src/modules/notifications/presentation.ts:247-278`
- `src/modules/notifications/persistence/prepareNotifications.ts:163-225`

Ví dụ Sales + Delivery nhận notification vì Delivery scope nhưng được render nội dung giàu dữ liệu theo Sales permission. Field presentation phải dựa trên matched grants của chính event/order.

### MR-P1-07 — Web Push queued trước revocation vẫn có thể gửi

Push payload được render và persist tại thời điểm tạo event. Worker preflight chỉ kiểm tra subscription active, expiration và `user.isActive`:

- `src/modules/notifications/persistence/prepareNotifications.ts:196-239`
- `src/modules/notifications/push/drainPushOutbox.ts:194-213, 467-486`

Nếu chỉ gỡ role/permission, user vẫn active và payload nhạy cảm cũ vẫn được gửi.

Giải pháp khả thi:

1. Snapshot `authorizationVersion` trên `PushDelivery`, hủy hoặc render lại khi mismatch; hoặc
2. Hủy pending deliveries trong cùng transaction thay đổi role/permission.

Phương án 1 an toàn hơn cho mọi đường thay đổi authorization nhưng cần schema và worker update.

### MR-P1-08 — Revocation không đóng cửa sổ mutation đang chạy

`getCurrentActor()` đọc actor trước transaction. Nếu role bị gỡ sau lần đọc đó, command nhạy cảm vẫn có thể commit vì transaction không kiểm tra lại `authorizationVersion` hoặc role grants.

Yêu cầu cho mutation nhạy cảm:

- Mang `authorizationVersion` vào decision context.
- Trong transaction, xác minh user active, version còn khớp và grant còn tồn tại trước business write; hoặc lock authorization row/grants theo chiến lược nhất quán.

### MR-P1-09 — Admin invariant dựa trên role đơn

Các command chỉ yêu cầu permission quản lý user rồi kiểm tra admin target/actor bằng một role:

- `src/modules/users/commands/assignRole.ts:14-59`
- `src/modules/users/commands/createUser.ts:19-40`
- `src/modules/users/commands/toggleActive.ts:14-54`
- `src/modules/users/commands/deleteUser.ts:12-31`

Hiện một actor có `user:update` nhưng không phải admin có thể gỡ/deactivate một admin nếu vẫn còn admin khác. UI che một số nút nhưng server không cấm đầy đủ.

Sau multi-role cần:

- `hasSystemRole(actor, "admin")` cho add/remove admin membership.
- Last-active-admin invariant tính trên `UserRole` và capability phục hồi hệ thống.
- Transaction `Serializable` cho toàn bộ check + mutation.
- Test hai thao tác đồng thời gỡ/deactivate admin.

### MR-P1-10 — Role management actions phụ thuộc `actor.roleId`

`updateRolePermissions` và `unassignAllUsersFromRole` dùng `actor.roleId === roleId` để chống tự khóa: `src/modules/roles/actions.ts:75-180`.

Ngoài ra:

- Bump authorization version bằng `user.updateMany({ where: { roleId } })` nên bỏ sót secondary memberships.
- “Unassign all” đang set `User.roleId = null`, không thể biểu diễn gỡ một membership.
- Delete role đếm `User.roleId`, không đếm join rows.
- Update permissions dùng delete-all/create-all; cần bảo vệ admin/system permissions và concurrent role edits.

### MR-P1-11 — Composite user edit không atomic

`updateUserFromEditorAction()` lần lượt gọi edit profile, assign role và reset password bằng các transaction/command riêng: `src/modules/users/actions.ts:62-88`.

Nếu update role set thất bại sau profile update, form báo thất bại nhưng dữ liệu đã thay đổi một phần. Multi-role làm validation phức tạp hơn; role set update nên atomic, hoặc UI/API phải thể hiện rõ partial result.

### MR-P1-12 — Session/JWT/credentials contract là singular

Toàn bộ contract hiện yêu cầu `roleId`/`roleSlug` đơn. Dashboard còn coi actor không có hai giá trị này là không có session hợp lệ: `src/app/(dashboard)/layout.tsx:23-40`.

Các thay đổi bắt buộc:

- Credentials record/query.
- `CurrentSessionUser` và `refreshSessionClaims`.
- NextAuth JWT/session type augmentation.
- Actor resolver.
- Dashboard layout và Navbar display.
- Realtime token generation input.
- Characterization tests.

Permission phải deduplicate và sort ổn định. `samePermissions()` hiện dùng `Set` cho fresh permissions nhưng vẫn so length gốc; duplicate permission từ nhiều role có thể gây rotate token liên tục và làm phình cookie nếu không chuẩn hóa trước.

### MR-P1-13 — Migration và rollback không thể dựa vào dual-write lâu dài

`User.roleId` không thể biểu diễn role thứ hai. Có thể backfill và dual-write khi mỗi user còn tối đa một role, nhưng ngay khi gán role thứ hai:

- Binary cũ đọc thiếu quyền/nhầm primary role.
- Rollback ứng dụng về version cũ không còn an toàn.
- Blue/green deployment với mixed versions cho kết quả authorization khác nhau.

Do đó feature flag phải giữ **max one role** cho đến khi mọi instance chỉ đọc model mới. Sau thời điểm role thứ hai đầu tiên được tạo, rollback phải là forward-fix hoặc có quy trình collapse role set được phê duyệt, không thể rollback binary tùy ý.

### MR-P1-14 — Audit không ghi nguồn grant

Audit log hiện ghi actor, thay đổi business và role relation hiện tại của actor. Sau multi-role, xem role hiện tại không cho biết role nào đã authorize hành động tại thời điểm đó; role cũng có thể đã đổi sau này.

Cần cân nhắc snapshot:

- `authorizationDecisionId` hoặc metadata;
- matched role/grant IDs và permission code;
- authorization version;
- scope reason (`created_by_self`, `assigned_to_self`, `global`, ...).

Không nên lưu toàn bộ permission set nếu không cần, vì tăng dữ liệu và có thể lộ cấu hình nội bộ.

### MR-P1-15 — Notification inbox cũ không được đánh giá lại eligibility

`getNotificationPage()` lọc theo `userId` và dùng permission hiện tại để render presentation, nhưng không xác minh user vẫn đủ điều kiện nhận/xem event sau khi role bị gỡ: `src/modules/notifications/application/getNotifications.ts:21-119`.

Ngay cả presentation fallback cũng có thể để lộ sự tồn tại event hoặc order code. Cần chốt BIZ-09 và triển khai một trong các policy:

- giữ inbox nhưng redacted hoàn toàn khi không còn row eligibility;
- ẩn/revoke notification không còn hợp lệ;
- giữ một tập metadata tối thiểu theo retention policy được phê duyệt.

Không nên xóa domain `NotificationEvent`; vấn đề là projection/delivery theo user.

## 8. Cản trở P2 — chất lượng, UX và hiệu năng

### MR-P2-01 — Auth load có thể tăng chi phí đáng kể

`auth()` refresh DB claims; `getCurrentActor()` gọi `auth()` rồi query authorization record. Dashboard layout gọi cả `auth()` và `getCurrentActor()` trong `Promise.all`: `src/app/(dashboard)/layout.tsx:23`.

`React.cache()` giúp memoize `getCurrentActor`, nhưng không loại bỏ mọi DB read nằm trong Auth.js callback. Khi join thêm `UserRole -> Role -> RolePermission`, chi phí và payload sẽ tăng.

Yêu cầu:

- Một normalized authorization loader theo request.
- Query chỉ select dữ liệu cần thiết.
- Index `(userId, roleId)`, `(roleId, userId)` trên `UserRole`.
- Thêm reverse index `(permissionId, roleId)` cho luồng bắt đầu từ permission.
- Đặt query budget và đo trước/sau bằng production-like data.

### MR-P2-02 — UI quản lý user là single-select

User editor/create form dùng `<select name="roleId">`; user list hiển thị một badge; change detection so một role:

- `src/app/(dashboard)/users/UserActionsClient.tsx`
- `src/app/(dashboard)/users/page.tsx:113-121`
- `src/modules/users/queries.ts:8-36`

Cần UX cho:

- multi-select/search;
- role nhạy cảm và tổ hợp bị cấm;
- preview effective permissions/scopes;
- diff trước khi lưu;
- cảnh báo role dư thừa do admin/broad role;
- trạng thái zero-role;
- atomic add/remove role set.

### MR-P2-03 — Role page và count semantics thay đổi

`Role.users` và `_count.users` hiện phản ánh một FK. Sau join table, query/count, modal “gỡ toàn bộ user”, delete confirmation và copy UI phải chuyển sang membership count.

### MR-P2-04 — Navbar và presentation cần quy tắc display role

Navbar hiển thị một `session.user.roleSlug`: `src/shared/components/Narbar.tsx:267`. Personal notification settings cũng trả một `actor.roleSlug`: `src/modules/notifications/settings/queries.ts:84-87`.

Phải quyết định hiển thị danh sách role, primary display role hay nhãn “N vai trò”. Không được dùng giá trị display này quay lại authorization.

### MR-P2-05 — Permission registry/seed/database có nguy cơ drift

Permission codes tồn tại ở:

- `src/permissions/registry.ts`;
- `prisma/seed.ts`;
- migration insert permission;
- notification rules và test fixtures.

Refactor scope/capability mới phải có một source-of-truth hoặc validation CI bảo đảm registry, seed và DB migration đồng bộ.

### MR-P2-06 — Existing tests đang khóa một số hành vi mâu thuẫn

Ví dụ authorization test hiện ghi nhận:

- Delivery list thấy assigned + unassigned.
- Custom role có cùng tên permission không tự nhận delivery semantics.
- Driver claim unassigned được phép.

Xem `src/__tests__/authorization/authz-policies.test.ts:59-162`.

Khi thay policy cần phân loại test:

- baseline hợp lệ phải giữ;
- behavior bug phải sửa expectation;
- characterization test cần thay bằng invariant test.

Không được “làm test xanh” bằng cách giữ lại semantics roleSlug cũ trong adapter mới.

### MR-P2-07 — Authorization invalidation có write amplification

Sửa permission của một role hiện tăng `authorizationVersion` cho toàn bộ user mang role đó. Với join table và role phổ biến, một thay đổi có thể update số lượng lớn user, tạo row locks, WAL/bloat và contention với session refresh hoặc role-set mutation.

Cần:

- query distinct affected user IDs;
- tránh bump nhiều lần cho cùng user trong một logical change;
- đo transaction duration theo cardinality production-like;
- cân nhắc chunking/outbox invalidation nếu quy mô vượt transaction budget, nhưng không để cửa sổ quyền cũ kéo dài không kiểm soát;
- test hai role cùng đổi đồng thời trên các user giao nhau.

## 9. Mô hình đích khuyến nghị

### 9.1. Data model

```prisma
model UserRole {
  userId       Int
  roleId       Int
  assignedAt   DateTime @default(now())
  assignedById Int?

  user       User  @relation("UserRoles", fields: [userId], references: [id], onDelete: Cascade)
  role       Role  @relation(fields: [roleId], references: [id], onDelete: Restrict)
  assignedBy User? @relation("UserRoleAssignedBy", fields: [assignedById], references: [id], onDelete: SetNull)

  @@id([userId, roleId])
  @@index([roleId, userId])
}
```

Lưu ý:

- Tên relation cụ thể cần điều chỉnh để tránh collision Prisma.
- `Role` deletion nên bị `Restrict` khi còn membership; command explicit sẽ cho audit và thông báo rõ hơn cascade.
- Nếu scope được lưu DB, cần thiết kế `RoleScope` hoặc scope trên grant trước khi chốt migration.
- `assignedById` là khuyến nghị để truy vết; cần quyết định retention khi actor bị xóa.

### 9.2. Actor model

```ts
type Actor = {
  id: number;
  name: string;
  phone: string;
  isActive: boolean;
  sessionVersion: number;
  authorizationVersion: number;
  roles: readonly ActorRoleGrant[];
  effectivePermissions: ReadonlySet<PermissionCode>;
};
```

`effectivePermissions` chỉ là projection tiện lợi cho menu và coarse route guard. Sensitive mutation không được chỉ dựa vào field này.

### 9.3. Authorization decision contract

```ts
type AuthorizationDecision =
  | {
      allowed: true;
      action: ActionCode;
      matchedRoleIds: readonly number[];
      matchedScopes: readonly ScopeCode[];
      allowedFields: readonly FieldCode[];
      authorizationVersion: number;
    }
  | {
      allowed: false;
      action: ActionCode;
      reasonCode: DenialReasonCode;
    };
```

Contract này phục vụ:

- server mutation;
- Prisma visibility filter;
- field projection;
- UI capability;
- notification presentation;
- structured authorization audit.

Client không cần nhận matched role IDs nếu đây là metadata nội bộ.

## 10. Ma trận scope/action tối thiểu phải đặc tả

Mọi action dưới đây phải có scope rõ ràng thay vì dùng một hàm access chung:

| Nhóm | Action/intent cần policy riêng |
|---|---|
| Order read | list, detail, dashboard aggregate, audit, notification, realtime refresh |
| Ownership | create, claim unassigned, unclaim, assign self, assign other, reassign |
| Order mutation | update basic, update coordinator delivery fields, update vehicle, delete |
| Status | cancel, reopen, prepare, mark prepared, start delivery, complete delivery, no-stock |
| Payment | view summary, view detail, update, upload evidence, submit approval, approve, reconcile, raw transaction view |
| Photo | issue upload, finalize, delete own, delete others, sign/read URL |
| Tracking | create public link, select public scopes, revoke link |
| User/role | assign role, remove role, replace role set, edit role permissions, delete role, deactivate user |

Mỗi action cần test trên ít nhất các row relationships:

```text
created_by_self
assigned_to_self
unassigned_claimable
created_and_assigned_to_self
created_by_other_assigned_to_other
global_scope
deleted_or_relation_missing
```

## 11. Migration strategy bắt buộc

### Phase A — Sửa policy hiện tại khi vẫn single-role

Mục tiêu là tách lỗi policy khỏi rủi ro schema:

1. Tách action khỏi scope.
2. Sửa Delivery unassigned mutation.
3. Sửa audit visibility.
4. Thêm server-side field projection.
5. Hợp nhất transition policy.
6. Sửa photo delete.
7. Đưa notification qua authorization decision chung.

Không thêm role thứ hai ở phase này.

### Phase B — Additive schema và backfill

1. Thêm `UserRole` và index.
2. Backfill một row từ mọi `User.roleId IS NOT NULL`.
3. Kiểm tra count và orphan.
4. Chưa xóa FK/cột cũ.
5. Chưa bump `authorizationVersion` chỉ vì backfill tương đương semantics.

Migration verification:

```sql
-- Ý tưởng kiểm tra, SQL thực tế phải review theo schema đã chốt.
SELECT COUNT(*) FROM users WHERE "roleId" IS NOT NULL;
SELECT COUNT(*) FROM user_roles;
SELECT "userId", COUNT(*) FROM user_roles GROUP BY "userId" HAVING COUNT(*) > 1;
```

Ở cuối Phase B, query thứ ba phải trả rỗng.

### Phase C — New read path, shadow decision

1. Actor/session đọc `UserRole` nhưng vẫn giới hạn một membership.
2. Chạy policy cũ và mới song song ở chế độ read-only.
3. Log decision mismatch không chứa PII.
4. So sánh query counts và latency.
5. Không dùng shadow result để allow request.

### Phase D — New write path, vẫn max-one-role

1. User editor ghi role set qua join table.
2. Nếu còn dual-write, transaction phải giữ `User.roleId` tương thích.
3. Role permission update bump authorization version của `distinct userId` qua memberships.
4. Admin invariant chạy trên join table.
5. Mọi instance production phải chạy code mới trước gate tiếp theo.

### Phase E — Enable multi-role có kiểm soát

1. Feature flag theo user/allowlist.
2. Bật cho internal test accounts.
3. Bắt đầu với tổ hợp đã được security/product phê duyệt.
4. Theo dõi decision mismatch, denied spike, token size, DB latency, push cancellation.
5. Có kill switch ngăn tạo role set mới; không giả định binary rollback an toàn.

### Phase F — Cleanup

Chỉ thực hiện sau một khoảng ổn định được thống nhất:

- Xóa read/write `User.roleId`.
- Xóa cột và relation cũ bằng migration riêng.
- Xóa compatibility types/adapters.
- Cập nhật seed/demo/import/export.
- Cập nhật tài liệu `agent.md` và sơ đồ kiến trúc.

## 12. Dependency graph triển khai

```text
Chốt business semantics + SoD
        |
        v
Permission/scope vocabulary
        |
        v
AuthorizationDecision engine
   /        |         \
  v         v          v
Order     Projection   Notification
policies  DTO/UI       recipient/presentation
   \        |         /
    v       v        v
  Actor/session/JWT contract
            |
            v
    UserRole additive schema
            |
            v
 User/role admin commands + invariants
            |
            v
 Shadow mode -> max-one write -> multi-role flag
```

Không nên đảo thứ tự bằng cách làm UI multi-select hoặc migration trước authorization semantics.

## 13. Test strategy và quality gates

### 13.1. Unit/property tests

- Actor role grant normalization: dedupe role, permission và deterministic sort.
- Read scope là OR của từng role scope.
- Mutation không bao giờ pair permission role A với scope role B.
- Admin membership helpers.
- Transition capability parity.
- Field projection theo matched grant.
- Role-combination/SoD validator.

### 13.2. Role combination matrix

Với năm role seed hiện tại, tối thiểu test:

- 5 single-role baselines.
- 10 cặp role không lặp.
- Các bộ ba có Sales/Delivery/Accountant.
- Admin + từng role.
- Custom role chỉ có action, chỉ có scope, và có cả hai.
- Zero-role, inactive và anonymous actor.

Mỗi tổ hợp chạy qua row relation và action matrix trong mục 10.

### 13.3. Integration tests

- List/detail/dashboard/audit cùng trả một tập row tương thích.
- API/RSC serialization không chứa field bị cấm.
- Notification recipient và presentation không lộ field qua secondary role không match row.
- Gỡ role làm Realtime token cũ bị từ chối.
- Gỡ role hủy/không gửi pending Web Push.
- Mutation đang chạy thất bại khi authorization version đổi trước commit.
- Concurrent last-admin operations chỉ một thao tác thành công.
- Role permission update rotate claims cho mọi distinct member.

### 13.4. Migration tests

- Backfill đủ, không duplicate/orphan.
- Deploy mixed-version chỉ tồn tại khi max-one-role được enforce.
- Migration retry/idempotency theo cơ chế Prisma được dùng.
- Rollback rehearsal trước role thứ hai.
- Backup/restore rehearsal trước drop cột cũ.

### 13.5. Performance tests

- Số query authorization trên page/request.
- Latency actor load với user có 1, 5, 20 role và role nhiều permission.
- JWT/cookie size sau dedupe.
- Notification recipient query trên production-like user/role cardinality.
- Bump authorization version khi sửa role có nhiều members.

### 13.6. Baseline hiện tại

Tại lần audit trước khi viết tài liệu:

- Typecheck, ESLint, boundary check và Prisma validation pass.
- 43 test authorization mục tiêu pass.
- Full suite có 332 test pass và 7 test fail thuộc nhóm public payment.

Full suite phải xanh trước khi lấy làm baseline multi-role để tránh nhầm regression mới với lỗi tồn tại trước.

## 14. Rollout gates

### Gate 0 — Business approval

- BIZ-01 đến BIZ-12 có owner và quyết định.
- Role-combination/SoD matrix được phê duyệt.
- Scope vocabulary được chốt.

### Gate 1 — Current-policy hardening

- Toàn bộ MR-P0 đã sửa khi vẫn single-role.
- Audit, field projection, Delivery unassigned và transition parity có regression tests.
- Full CI xanh.

### Gate 2 — Additive data model

- `UserRole` migration/backfill verified.
- Mọi user có tối đa một membership.
- New actor/session path shadow-match với legacy path.
- Không tăng đáng kể query/latency ngoài budget đã chốt.

### Gate 3 — Authorization lifecycle

- Role add/remove/update rotate `authorizationVersion` đúng.
- Realtime, queued Web Push và in-flight sensitive mutation có revocation behavior đã test.
- Admin invariant và SoD chạy trong transaction.

### Gate 4 — Internal multi-role

- Feature flag chỉ cho allowlist.
- Không có decision mismatch chưa giải thích.
- Audit ghi được grant source.
- Có kill switch và runbook xử lý account bị cấp thừa quyền.

### Gate 5 — General availability

- Tất cả combination tests xanh.
- Monitoring ổn định qua khoảng soak được thống nhất.
- Support/admin UI hiển thị và chỉnh role set chính xác.
- Production backup và forward-fix plan được xác nhận.

### Gate 6 — Legacy removal

- Không còn binary hoặc job nào đọc `User.roleId`.
- Không còn token/session contract singular.
- Drop column bằng migration riêng sau backup.

## 15. Observability và runbook cần bổ sung

### 15.1. Metrics

- `authz_decision_total{action,result,reason}`.
- `authz_shadow_mismatch_total{action,mismatch_type}`.
- `authz_actor_load_duration_ms` và query count.
- `authz_version_mismatch_total` cho transaction/realtime/push.
- `role_assignment_rejected_total{reason}`.
- `push_cancelled_authorization_changed_total`.

Không gắn customer name, phone, order note hoặc raw permission set vào metric label.

### 15.2. Structured log

Cho denial/mismatch nhạy cảm, log tối thiểu:

- actor ID;
- action code;
- resource ID nếu policy cho phép log;
- authorization version;
- matched role IDs hoặc hash/ID của decision;
- reason code;
- request correlation ID.

### 15.3. Kill switch

Cần tối thiểu hai control:

1. Chặn add/replace role set có hơn một role.
2. Tắt evaluation mode mới và quay về legacy **chỉ khi dữ liệu vẫn max-one-role**.

Sau khi đã có multi-role production, kill switch nên chặn mutation role mới và dùng forward-fix policy; không được âm thầm chọn một role rồi hạ quyền hoặc cấp sai quyền.

## 16. Danh mục file chịu tác động

Danh sách này là impact inventory, không phải giới hạn duy nhất khi implementation bắt đầu.

### Schema, seed, migration

- `prisma/schema.prisma`
- `prisma/seed.ts`
- migration mới cho `UserRole`, index, backfill, compatibility và drop legacy
- migration/RLS Realtime nếu claims contract thay đổi

### Authentication/session/actor

- `src/modules/authz/domain/actor.ts`
- `src/modules/authz/server/getCurrentActor.ts`
- `src/modules/authz/server/guards.ts`
- `src/infrastructure/credentialsAuth.ts`
- `src/infrastructure/sessionClaims.ts`
- `src/infrastructure/auth.ts`
- `src/types/next-auth.d.ts`
- `src/app/(dashboard)/layout.tsx`
- `src/lib/crypto.ts`

### Authorization/order/payment/tracking

- `src/modules/authz/policies/orderVisibility.ts`
- `src/modules/authz/policies/orderCommands.ts`
- `src/modules/orders/transitions.ts`
- `src/modules/orders/application/queries/getOrderList.ts`
- `src/modules/orders/application/queries/getOrderById.ts`
- `src/modules/orders/application/queries/getDashboardStats.ts`
- toàn bộ order command gọi `canActorAccessOrder`/`authorizeOrderCommand`
- photo authorization/delete/finalize/upload ticket flows
- payment operations/review queue/provider requests có actor permission
- `src/modules/tracking/application/generateTrackingLink.ts`
- `src/app/api/orders/route.ts`

### Audit/notification/realtime/push

- `src/modules/audit/queries.ts`
- `src/app/(dashboard)/audit/page.tsx`
- `src/modules/notifications/recipients/resolveRecipients.ts`
- `src/modules/notifications/presentation.ts`
- `src/modules/notifications/persistence/prepareNotifications.ts`
- `src/modules/notifications/application/getNotifications.ts`
- `src/modules/notifications/settings/queries.ts`
- `src/modules/notifications/push/drainPushOutbox.ts`
- `src/app/api/notifications/route.ts`
- `src/app/api/realtime/token/route.ts`

### User/role management và UI

- `src/modules/users/queries.ts`
- `src/modules/users/actions.ts`
- `src/modules/users/commands/createUser.ts`
- `src/modules/users/commands/assignRole.ts` hoặc command role-set mới
- `src/modules/users/commands/toggleActive.ts`
- `src/modules/users/commands/deleteUser.ts`
- `src/modules/roles/actions.ts`
- `src/modules/roles/queries.ts`
- `src/modules/roles/schema.ts`
- `src/app/(dashboard)/users/*`
- `src/app/(dashboard)/roles/*`
- `src/shared/components/Narbar.tsx`

### Test

- `src/__tests__/authorization/authz-policies.test.ts`
- `src/__tests__/characterization/auth-session.test.ts`
- `src/__tests__/characterization/order-permissions.test.ts`
- `src/__tests__/characterization/order-transitions.test.ts`
- `src/__tests__/queries/order-list-query.test.ts`
- user/role session revocation tests
- notification recipient/presentation/outbox tests
- fixtures Actor trong order/payment command tests
- migration/integration/concurrency tests mới

## 17. Definition of Done toàn chương trình

Refactor chỉ được xem là hoàn thành khi:

1. Không còn security decision dựa trên một `actor.roleSlug` đại diện.
2. Không còn sensitive mutation chỉ kiểm tra effective permission union + scope union.
3. Mọi read path áp cùng visibility semantics và project field phía server.
4. Notification recipient/presentation dùng cùng authorization decision với order.
5. Revocation chặn session claims cũ, Realtime, Web Push pending và transaction nhạy cảm.
6. Last-admin và role-combination constraints an toàn dưới concurrency.
7. User/role UI thao tác atomic trên role set và hiển thị effective access dễ hiểu.
8. Migration/backfill/rollback đã được rehearsal trên bản sao dữ liệu production-like.
9. Full CI, combination matrix, migration test và performance budget đều pass.
10. Legacy `User.roleId` được xóa chỉ sau khi không còn consumer cũ.
11. `agent.md`, runbook, seed và security documentation được cập nhật theo implementation mới.

## 18. Việc không nên làm

- Không thêm `roles: Role[]` rồi chỉ `flatMap` permission cho mọi policy.
- Không tạo `primaryRoleSlug` và tiếp tục branch security theo role đó.
- Không dùng “active role selector” phía client như ranh giới bảo mật.
- Không migration/drop `User.roleId` trong một lần deploy không có compatibility window.
- Không cho phép role thứ hai khi còn instance/job cũ đang chạy.
- Không giữ field nhạy cảm trong payload rồi chỉ ẩn bằng component.
- Không sửa từng query bằng điều kiện role riêng; phải đi qua decision/scope contract chung.
- Không dựa vào UI để bảo vệ admin hoặc tổ hợp role cấm.
- Không coi full permission union là đủ để giải thích/audit một mutation.

## 19. Bước tiếp theo đề xuất

1. Review và chốt BIZ-01 đến BIZ-12 với product/operations/security.
2. Viết ADR cho authorization composition và scope model.
3. Tạo work breakdown từ MR-P0 trước, vẫn giữ single-role.
4. Sau khi policy hardening và CI xanh, mới thiết kế migration `UserRole` chi tiết.

Tài liệu này nên được cập nhật sau mỗi quyết định nghiệp vụ hoặc khi một blocker được đóng; không nên dùng như checklist tĩnh trong suốt rollout.
