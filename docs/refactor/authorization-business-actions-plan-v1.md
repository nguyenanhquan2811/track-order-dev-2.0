# Plan V1 — Tập trung phân quyền theo nghiệp vụ

> Dự án: Track Order Status App  
> Ngày chốt: 2026-09-05  
> Trạng thái: **Đã chốt phương án, chưa triển khai**  
> Phạm vi: RBAC của người dùng nội bộ từ Server Component, UI capability đến Server Action/application command

## 1. Kết luận

V1 thay các biểu thức kiểm tra permission rời rạc bằng một vocabulary nghiệp vụ có type và một registry ánh xạ tập trung. Mỗi nơi cần phân quyền truyền `BusinessAction` cùng context nghiệp vụ vào authorization kernel; kernel trả về một decision duy nhất để:

- Server Component bảo vệ route và chuẩn bị capability cho UI.
- UI chỉ render theo capability server đã cấp, không tự diễn giải permission.
- Server Action/application command bắt buộc đánh giá lại cùng business action trên dữ liệu mới nhất.
- Query áp dụng scope đã được hợp nhất từ toàn bộ tập quyền của actor.

Mapping `BusinessAction -> permission requirement + scope policy + invariant policy` phải nằm tại một registry `server-only` trong `src/lib/authorization/`. Permission code trong database và `src/permissions/registry.ts` không bị đổi tên trong V1.

Mặc định V1 không thay đổi nghiệp vụ đang ổn định. Chỉ các hiệu chỉnh được ghi rõ tại mục 4 của tài liệu này mới được phép thay đổi hành vi; mọi thay đổi khác chuyển sang V2.

## 2. Mục tiêu và ngoài phạm vi

### 2.1. Mục tiêu

1. Định nghĩa type đầy đủ cho các nghiệp vụ cần authorization.
2. Có một registry tập trung và được TypeScript kiểm tra tính đầy đủ.
3. Server là nguồn quyết định cuối cùng ở mọi mutation và query có dữ liệu nhạy cảm.
4. UI và server dùng cùng business action thay vì lặp lại permission code.
5. Tách action permission, data scope, ownership và business invariant thành các khái niệm độc lập.
6. Hợp nhất scope của toàn bộ tập quyền; kết quả không phụ thuộc thứ tự permission trong mảng.
7. Giữ riêng quyền xem page và quyền thực thi command.
8. Có characterization test trước khi thay call site và parity test sau khi thay.
9. CI phát hiện business action thiếu mapping hoặc call site mới kiểm tra permission trực tiếp.

### 2.2. Ngoài phạm vi V1

- Không đổi schema role/permission hoặc mã permission trong database.
- Không triển khai multi-role schema.
- Không thiết kế lại toàn bộ order/payment state machine.
- Không thống nhất lại ma trận trạng thái gán tài xế nếu việc đó đổi hành vi hiện tại.
- Không đổi scope audit log, dashboard aggregate, realtime hoặc notification recipient ngoài các quyết định được chốt.
- Không gộp/xóa các command trùng lặp nếu chưa có characterization test cho từng entrypoint.
- Không biến token public, webhook signature hoặc internal cron secret thành RBAC permission của user.

## 3. Nguyên tắc kiến trúc

### 3.1. Vocabulary

| Khái niệm | Ý nghĩa |
|---|---|
| `PermissionCode` | Mã quyền thấp tầng đang lưu trong database, ví dụ `order:update:delivery`. |
| `BusinessFlow` | Một luồng lớn như xử lý giao hàng, thanh toán hoặc quản lý user. |
| `BusinessAction` | Một quyết định authorization nguyên tử, ví dụ `order.delivery.claim`. |
| `Action permission` | Actor có được thực hiện loại hành động đó hay không. |
| `Data scope` | Những record nào actor được đọc hoặc tác động. |
| `Ownership` | Quan hệ giữa actor và record: creator, assignee, uploader hoặc target user. |
| `Invariant` | Điều kiện không được permission ghi đè, ví dụ không vô hiệu hóa admin cuối cùng. |
| `AuthorizationDecision` | Kết quả allow/deny có action, scope, matched permission và reason code. |
| `CapabilitySnapshot` | Tập boolean đã được server tính cho đúng actor và đúng context để truyền xuống UI. |

### 3.2. Cấu trúc file dự kiến

```text
src/lib/authorization/
├── business-actions.ts
│   └── Constant, BusinessAction và BusinessActionContextMap dùng chung type
├── business-policy-registry.server.ts
│   └── SINGLE SOURCE OF TRUTH ánh xạ mọi BusinessAction
├── authorize-business-action.server.ts
│   └── evaluate/require business action, chỉ chạy server
├── resolve-capabilities.server.ts
│   └── Tính capability snapshot cho Server Component
├── decision.ts
│   └── AuthorizationDecision, reason code và kiểu scope
└── scopes/
    └── order-scope.server.ts
        └── Hợp nhất và compile order scope sang Prisma where/predicate

src/modules/authz/policies/
├── order-status-policy.ts
├── order-delivery-policy.ts
├── order-photo-policy.ts
├── payment-policy.ts
├── user-policy.ts
└── role-policy.ts
```

Quy tắc tổ chức:

- Chỉ `business-actions.ts` chứa constant/type an toàn để import ngoài server.
- Registry và evaluator phải có `import "server-only"`.
- Mapping của tất cả business action nằm trong đúng một registry.
- Policy phức tạp có thể nằm theo module, nhưng registry phải trỏ rõ action tới policy đó.
- Client Component không import registry, evaluator, Actor hoặc `PERMISSIONS` để tự suy luận quyền.
- `src/permissions/registry.ts` tiếp tục là registry của permission code; registry mới quản lý ý nghĩa nghiệp vụ.

### 3.3. Type contract mục tiêu

Đây là contract định hướng, tên cuối cùng có thể được tinh chỉnh khi triển khai nhưng không được làm thay đổi semantics đã chốt:

```ts
export const BUSINESS_ACTIONS = {
  ORDER: {
    LIST_VIEW: "order.list.view",
    DETAIL_VIEW: "order.detail.view",
    CREATE: "order.create",
    DELIVERY_CLAIM: "order.delivery.claim",
    DELIVERY_ASSIGN: "order.delivery.assign",
    STATUS_TRANSITION: "order.status.transition",
  },
  PAYMENT: {
    STATUS_UPDATE: "payment.status.update",
    APPROVAL_DECIDE: "payment.approval.decide",
    PROVIDER_REQUEST_RETRY: "payment.provider_request.retry",
  },
  USER: {
    PROFILE_EDIT: "user.profile.edit",
    ROLE_ASSIGN: "user.role.assign",
    PASSWORD_RESET: "user.password.reset",
    ACTIVE_STATUS_UPDATE: "user.active_status.update",
  },
} as const;

export type BusinessAction = DeepValue<typeof BUSINESS_ACTIONS>;

export interface BusinessActionContextMap {
  "order.delivery.claim": OrderAssignmentContext;
  "order.status.transition": OrderTransitionContext;
  "payment.provider_request.retry": PaymentProviderRequestContext;
  "user.role.assign": UserRoleAssignmentContext;
  // Mọi action trong registry phải có context tương ứng.
}

export async function authorizeBusinessAction<A extends BusinessAction>(
  actor: Actor,
  action: A,
  context: BusinessActionContextMap[A],
): Promise<AuthorizationDecision<A>>;
```

Registry phải dùng `satisfies Record<BusinessAction, BusinessPolicyDefinition>` để compilation thất bại nếu thêm action nhưng quên mapping.

### 3.4. Decision contract

```ts
type AuthorizationDecision<A extends BusinessAction = BusinessAction> = {
  action: A;
  allowed: boolean;
  reasonCode?: AuthorizationReasonCode;
  matchedPermissions: readonly PermissionCode[];
  scope: ResolvedScope;
};
```

- UI chỉ nhận boolean/capability cần thiết, không nhận lý do nội bộ hoặc matched grant.
- Server log có thể dùng `reasonCode`; không đưa permission code nhạy cảm vào error cho user.
- `allowed` của UI không có giá trị bảo mật sau thời điểm render; command luôn đánh giá lại.

## 4. Ranh giới thay đổi hành vi trong V1

### 4.1. Quy tắc mặc định

Ngoài danh sách ngoại lệ bên dưới, mọi call site phải cho kết quả tương đương trước và sau refactor đối với cùng:

- Actor và tập permission.
- Record/target.
- Ownership/assignment/uploader.
- Trạng thái order/payment.
- Route, UI surface hoặc command entrypoint.

Nếu UI và server hiện khác nhau nhưng chưa có quyết định chốt, V1 biểu diễn thành hai action/checkpoint riêng và không tự đồng bộ chúng.

### 4.2. Các hiệu chỉnh đã được chấp thuận trong V1

| ID | Hiệu chỉnh được phép | Contract sau V1 |
|---|---|---|
| V1-C01 | Xóa ảnh lấy server làm chuẩn | Actor truy cập được order và là uploader hoặc có `ORDER.DELETE`; giữ nguyên khóa theo loại ảnh, order status và payment status. UI nhận capability từ server. |
| V1-C02 | UI chuyển trạng thái lấy server policy làm chuẩn | Reopen và các transition dùng cùng context-aware capability với command. Chuyển sang `DELIVERING/DELIVERED` vẫn yêu cầu actor là tài xế được chỉ định. |
| V1-C03 | Tách cập nhật và duyệt thanh toán legacy | Cập nhật thường: creator **và** `PAYMENT.UPDATE`. Duyệt/từ chối `AWAIT_APPROVAL`: `PAYMENT.APPROVE`, không yêu cầu creator; vẫn áp dụng row scope và invariant thanh toán. |
| V1-C04 | Retry QR dùng cùng business action ở UI và server | `payment.provider_request.retry` ánh xạ `PAYMENT.UPDATE`; Server Component tính capability, server command đánh giá lại permission và order scope. |
| V1-C05 | Payment settings có read-only mode | `SETTINGS_VIEW` chỉ xem; các control mutation yêu cầu `SETTINGS_UPDATE`; command tiếp tục enforce server-side. |
| V1-C06 | Tracking page và navigation đồng bộ | Route tạo tracking được guard bằng `ORDER.VIEW_DETAIL_PUBLIC`; command vẫn kiểm tra lại permission và order scope. |
| V1-C07 | Notification preference cá nhân hiện cho mọi active actor | Navbar không yêu cầu `ORDER.VIEW`; page/action vẫn chỉ truy cập preference của chính actor. |
| V1-C08 | User action tách capability theo actor và target | `profile.edit`, `role.assign`, `active_status.update` dùng `USER.UPDATE`; `password.reset` dùng `USER.RESET_PASSWORD`; giữ các invariant self/admin/last-admin. |
| V1-C09 | Role admin bất biến | Không update tên, mô tả, permission; không unassign hàng loạt; không delete role có slug `admin`. UI và server cùng dùng policy. |
| V1-C10 | Delivery queue dựa trên permission, không dựa vào tên role | Actor có `ORDER.UPDATE_DELIVERY` thấy đơn chưa phân công và đơn gán cho mình trên list, được claim về mình; quyền này không tự cấp quyền xem detail. |
| V1-C11 | Hợp nhất scope từ toàn bộ tập quyền | Scope là hợp của mọi grant; `ALL` bao phủ scope hẹp; kết quả không phụ thuộc thứ tự permission. |

Không được mở rộng danh sách này trong lúc triển khai nếu chưa cập nhật tài liệu và được duyệt lại.

## 5. Permission và scope là hai trục độc lập

### 5.1. Trình tự đánh giá

Authorization kernel thực hiện theo thứ tự:

1. Xác thực actor tồn tại và đang active.
2. Kiểm tra action permission của business action.
3. Thu thập mọi scope grant từ toàn bộ permission set.
4. Hợp nhất và normalize scope.
5. Kiểm tra record có thuộc resolved scope hay không.
6. Áp dụng ownership và invariant riêng của action.
7. Trả decision; mặc định deny nếu thiếu mapping/context hoặc policy lỗi.

Scope rộng không thay thế action permission. Ví dụ actor chỉ có `ORDER.VIEW_ENTIRE` có thể xem toàn bộ order nhưng không được claim order nếu thiếu `ORDER.UPDATE_DELIVERY`.

### 5.2. Scope lattice của order trong V1

| Permission/grant hiện tại | Scope đóng góp |
|---|---|
| `ORDER.VIEW_ENTIRE` | `ALL` |
| `ORDER.UPDATE_INFOR` | `ALL`, giữ nguyên semantics hiện tại trong V1 |
| `ORDER.CREATE` | `CREATED_BY_ACTOR` |
| `ORDER.UPDATE_DELIVERY` trên list | `ASSIGNED_TO_ACTOR OR UNASSIGNED` |
| `ORDER.UPDATE_DELIVERY` trên detail | `ASSIGNED_TO_ACTOR` khi policy detail yêu cầu |
| Quan hệ order thông thường | `CREATED_BY_ACTOR OR ASSIGNED_TO_ACTOR` theo call site hiện tại |

Quy tắc normalize:

- Nếu có `ALL`, kết quả là `ALL`.
- Các scope không bao hàm nhau được hợp bằng `OR`.
- Không dùng first-match `if/else` để chọn một permission đại diện.
- Không dựa vào thứ tự phần tử trong `actor.permissions`.

Ví dụ:

```text
CREATE + UPDATE_DELIVERY
=> createdById = actor.id
   OR deliveryPersonId = actor.id
   OR deliveryPersonId IS NULL

UPDATE_DELIVERY + VIEW_ENTIRE
=> scope ALL, nhưng action claim vẫn cần UPDATE_DELIVERY

VIEW_ENTIRE không có UPDATE_DELIVERY
=> xem được ALL, không được claim/assign
```

### 5.3. Delivery queue là nghiệp vụ đã chốt

```text
Actor có ORDER.UPDATE_DELIVERY
    ├── Có thể mở list nếu đồng thời qua được order.list.view
    ├── List thấy đơn chưa phân công
    ├── List thấy đơn đã gán cho bản thân
    ├── Có thể claim đơn chưa phân công về chính mình
    └── Không mặc nhiên có order.detail.view
```

`roleSlug === "delivery"` không được dùng để quyết định nghiệp vụ này. `roleSlug` chỉ còn là metadata hiển thị hoặc invariant admin đã được chốt; quyền delivery đến từ permission set.

## 6. Danh mục business action V1

Danh mục dưới đây là contract migration. Khi triển khai phải đối chiếu lại từng call site và thêm test trước khi xóa check cũ.

### 6.1. Route, dashboard và navigation

| Business action | Permission/auth hiện tại | Scope/context | Quyết định V1 |
|---|---|---|---|
| `dashboard.view` | `ORDER.VIEW` | Order stats theo scope hiện tại | Thay page/nav check bằng action; chưa sửa drift của dashboard aggregate. |
| `order.list.view` | `ORDER.VIEW` | Hợp scope của actor | Dùng cho page, API và nav danh sách. |
| `order.detail.view` | `ORDER.VIEW_DETAIL` | Order context | Tách độc lập với mutation action. |
| `order.create.page.view` | `ORDER.CREATE` | Không có row context | Page và nút tạo dùng cùng action. |
| `payment.review_queue.view` | `PAYMENT.TRANSACTION_VIEW` | Payment review context | Page/query cùng action. |
| `audit.order_history.view` | `AUDIT.ORDER_STATUS_HISTORY_VIEW` | Giữ global audit query hiện tại | Scope audit redesign để V2. |
| `tracking.manage.page.view` | `ORDER.VIEW_DETAIL_PUBLIC` | Không có order cho đến khi nhập code | Thêm Server Component guard trong V1. |
| `notification.preferences.view` | Active actor | Chỉ preference của actor | Navbar không phụ thuộc `ORDER.VIEW`. |
| `notification.rules.manage` | `ROLE.UPDATE` | Global notification configuration | Page và mutation cùng action. |
| `calendar.manage.page.view` | `SYSTEM_SETTING.VIEW_MANAGE` | Global settings | Giữ mapping hiện tại. |
| `storage.manage.view` | `SYSTEM_SETTING.VIEW_MANAGE` | Global storage metrics/run | Giữ mapping hiện tại. |
| `vehicle_catalog.manage.page.view` | `ORDER.UPDATE_INFOR` | Global vehicle catalog | Giữ mapping hiện tại. |
| `payment.settings.view` | `PAYMENT.SETTINGS_VIEW` | Global payment configuration | Trả read-only nếu không có update capability. |
| `user.list.view` | `USER.VIEW_LIST` | User list | Giữ mapping hiện tại. |
| `role.list.view` | `ROLE.VIEW_LIST` | Role list | Giữ mapping hiện tại. |

Các menu filter như “Đơn cần cập nhật” và “Đơn chưa hoàn thành” tiếp tục là navigation capability riêng; V1 không tự biến chúng thành row authorization mới.

### 6.2. Order read và field presentation

| Business action | Permission expression hiện tại | Ghi chú V1 |
|---|---|---|
| `order.list.field.delivery_info.view` | `VIEW_ENTIRE OR CREATE` | Giữ đúng biểu thức UI hiện tại. |
| `order.list.field.status.view` | `VIEW_ENTIRE OR CREATE OR UPDATE_STATUS` | Giữ đúng biểu thức UI hiện tại. |
| `order.list.field.payment_status.view` | `VIEW_ENTIRE OR PAYMENT.VIEW` | V1 chỉ quản lý presentation, chưa project field khỏi payload. |
| `order.list.field.creator.view` | `VIEW_ENTIRE` | Giữ hiện trạng. |
| `order.list.field.delivery_person.view` | `CREATE OR UPDATE_INFOR OR VIEW_ENTIRE` | Giữ hiện trạng. |
| `order.list.field.created_at.view` | `VIEW_ENTIRE OR CREATE` | Giữ hiện trạng. |

Việc UI ẩn field không được xem là data security. Server-side field projection là hạng mục V2.

### 6.3. Order command

| Business action | Action permission | Scope/ownership/invariant |
|---|---|---|
| `order.create` | `ORDER.CREATE` | Không có existing-row scope; giữ validation hiện tại. |
| `order.basic_info.update` | `ORDER.UPDATE_BASIC` | Order scope hiện tại, version và field validation. |
| `order.delivery.address.update` | `ORDER.UPDATE_INFOR` | Order scope hiện tại. |
| `order.delivery.dispatch_note.update` | `ORDER.UPDATE_INFOR` | Order scope hiện tại. |
| `order.delivery.vehicle.update` | `ORDER.UPDATE_INFOR OR ORDER.UPDATE_DELIVERY` | Nếu theo nhánh delivery thì giữ ownership/scope delivery. |
| `order.delivery.claim` | `ORDER.UPDATE_DELIVERY` | Order chưa phân công; gán cho actor; không yêu cầu detail permission. |
| `order.delivery.unclaim` | `ORDER.UPDATE_DELIVERY` | Actor là assignee hiện tại, trừ actor có quyền điều phối rộng. |
| `order.delivery.assign` | `ORDER.UPDATE_DELIVERY` | Assign người khác chỉ khi đồng thời có `UPDATE_INFOR OR VIEW_ENTIRE`. |
| `order.delivery.reassign` | `ORDER.UPDATE_DELIVERY` | Giữ ownership, state lock và actor/target validation hiện tại. |
| `order.status.transition` | Policy theo from/to status | Permission, scope, state machine, assignment, evidence và version đều ở server. |
| `order.status.reopen` | Creator + `CREATE`, hoặc `UPDATE_INFOR`, hoặc `VIEW_ENTIRE` | Chỉ `CANCELLED -> CREATED`; `CANCELLED` không bị coi là trạng thái bất biến. |
| `order.delete` | `ORDER.DELETE` | Order scope, version và financial/provider invariants. |

Ma trận trạng thái assign/unassign ở list, detail và command được đưa vào registry theo checkpoint hiện tại. V1 không ép thành một state matrix mới nếu kết quả khác hiện trạng; mục tiêu “chỉ đổi tài xế trước `DELIVERING`” để V2.

### 6.4. Photo và upload

| Business action | Permission/ownership | Invariant |
|---|---|---|
| `order.delivery_photo.upload` | `ORDER.UPDATE_DELIVERY` và actor là assignee | Giữ rule theo `PREPARED`, `DELIVERING`, `SELF_PICKUP` và photo type. |
| `order.payment_photo.upload` | `PAYMENT.UPDATE`; creator hoặc actor có `VIEW_ENTIRE/UPDATE_INFOR` | Không upload khi payment đã `PAID`. |
| `order.photo.delete` | Actor trong order scope và `(uploader OR ORDER.DELETE)` | Giữ khóa delivery photo sau `DELIVERED`; giữ evidence tối thiểu ở `AWAIT_APPROVAL/PAID`. |

Issue upload URL, finalize và discard phải dùng cùng business action/photo context; không chỉ tin loại ảnh do client gửi.

### 6.5. Tracking nội bộ

| Business action | Permission | Scope/invariant |
|---|---|---|
| `tracking.link.create` | `ORDER.VIEW_DETAIL_PUBLIC` | Order visibility, expiry và order state hiện tại. |
| `tracking.link.revoke` | `ORDER.VIEW_DETAIL_PUBLIC` | Cùng order visibility với create. |

Public tracking bằng opaque token tiếp tục dùng token scope, expiry và revocation riêng; không đưa public visitor vào Actor/RBAC registry.

### 6.6. Payment

| Business action | Permission | Scope/invariant |
|---|---|---|
| `payment.operations.view` | `PAYMENT.VIEW OR PAYMENT.TRANSACTION_VIEW` | Order detail scope hiện tại. |
| `payment.transaction.view` | `PAYMENT.TRANSACTION_VIEW` | Chỉ dữ liệu transaction được query cho capability này. |
| `payment.transaction.raw.view` | `PAYMENT.TRANSACTION_RAW_VIEW` | Giữ raw-data presentation hiện tại. |
| `payment.evidence.view` | `PAYMENT.VIEW_DETAIL` | Giữ projection hiện tại. |
| `payment.status.update` | `PAYMENT.UPDATE` và actor là order creator | Chỉ luồng legacy không phải approval. Đây là hiệu chỉnh V1-C03. |
| `payment.approval.decide` | `PAYMENT.APPROVE` | Không yêu cầu creator; giữ order scope, `AWAIT_APPROVAL`, intent/evidence/version invariant. |
| `payment.review_case.link` | `PAYMENT.APPROVE` | Giữ review/order matching policy hiện tại. |
| `payment.transaction.reconcile` | `PAYMENT.RECONCILE` | Giữ order scope/allocation invariant hiện tại. |
| `payment.provider_request.retry` | `PAYMENT.UPDATE` | Server load payment intent + order, đánh giá scope và trạng thái request trước update. |
| `payment.settings.view` | `PAYMENT.SETTINGS_VIEW` | Read-only nếu thiếu update. |
| `payment.settings.update` | `PAYMENT.SETTINGS_UPDATE` | Update policy, tạo tài khoản, default và active state. |

UI không dùng `PAYMENT.UPDATE` làm điều kiện thay thế cho `PAYMENT.APPROVE`, và ngược lại.

### 6.7. User

| Business action | Permission | Actor/target invariant |
|---|---|---|
| `user.create` | `USER.UPDATE` (`user:update:infor`) | Chỉ admin được tạo user mang role admin. |
| `user.profile.edit` | `USER.UPDATE` | Capability nhận actor và target; self-edit cũng cần permission này theo quyết định V1. |
| `user.role.assign` | `USER.UPDATE` | Không đổi role của chính mình; chỉ admin gán role admin; không gỡ admin cuối cùng. |
| `user.password.reset` | `USER.RESET_PASSWORD` | Không dùng `USER.UPDATE`; capability vẫn nhận target context. |
| `user.active_status.update` | `USER.UPDATE` | Không tự vô hiệu hóa; không vô hiệu hóa admin cuối cùng. |
| `user.delete` | `USER.DELETE` | Không tự xóa; không xóa admin cuối cùng; giữ FK/integrity check. |

`updateUserFromEditorAction` phải đánh giá từng sub-action trước khi thực hiện. Không được dùng capability `profile.edit` để ngầm cho phép assign role hoặc reset password. Nếu giữ một request tổng hợp, phải preflight toàn bộ requested sub-action trước write để tránh partial update do sub-action sau bị deny.

### 6.8. Role

| Business action | Permission | Target invariant |
|---|---|---|
| `role.create` | `ROLE.CREATE` | Giữ validation hiện tại. |
| `role.update` | `ROLE.UPDATE` | Cấm mọi update khi target slug là `admin`; giữ self-lockout protection. |
| `role.users.unassign_all` | `ROLE.DELETE` | Không target role hiện tại của actor; không target `admin`. |
| `role.delete` | `ROLE.DELETE` | Không xóa `admin`; không xóa role còn user. |

### 6.9. Notification, calendar, vehicle, storage và audit

| Business action | Permission/auth | Ghi chú |
|---|---|---|
| `notification.inbox.view` | Active actor | Chỉ notification của actor. |
| `notification.inbox.mark_read` | Active actor | Chỉ record của actor. |
| `notification.preferences.update` | Active actor | Chỉ preference của actor và event actor đủ điều kiện nhận. |
| `notification.rules.update` | `ROLE.UPDATE` | DB rule tiếp tục dùng permission OR như hiện tại. |
| `notification.event.receive` | Dynamic notification rule | Registry trỏ tới resolver data-driven; không hard-code lại toàn bộ rule vào client. |
| `calendar.schedule.update` | `SYSTEM_SETTING.VIEW_MANAGE` | Giữ mã quyền hiện tại dù tên chứa `VIEW`. |
| `calendar.holiday.create` | `SYSTEM_SETTING.VIEW_MANAGE` | Giữ mapping hiện tại. |
| `calendar.holiday.delete` | `SYSTEM_SETTING.VIEW_MANAGE` | Giữ mapping hiện tại. |
| `vehicle.create` | `ORDER.UPDATE_INFOR` | Giữ mapping hiện tại. |
| `vehicle.update` | `ORDER.UPDATE_INFOR` | Giữ mapping hiện tại. |
| `vehicle.active_status.update` | `ORDER.UPDATE_INFOR` | Giữ mapping hiện tại. |
| `storage.dashboard.view` | `SYSTEM_SETTING.VIEW_MANAGE` | Giữ mapping hiện tại. |
| `storage.cleanup_run.view` | `SYSTEM_SETTING.VIEW_MANAGE` | Giữ mapping hiện tại. |
| `audit.order_history.view` | `AUDIT.ORDER_STATUS_HISTORY_VIEW` | V1 giữ phạm vi global hiện tại. |

## 7. Các authorization boundary không dùng user RBAC

Các luồng sau vẫn phải có typed authorization contract, nhưng không ánh xạ sang `PermissionCode` của user:

| Boundary | Cơ chế authority |
|---|---|
| Public order tracking | Opaque token hash, scope, expiry, revocation và rate limit. |
| Public payment snapshot/evidence/realtime | Public payment token/grant và payment state. |
| Payment webhooks | Provider signature, idempotency và payload validation. |
| Internal payment/push/storage workers | Internal secret/signature và deployment configuration. |
| Authentication routes | Session/login/register policy riêng. |

Không được làm yếu các boundary này bằng cách coi “không có BusinessAction” là public mặc định.

## 8. Luồng sử dụng sau V1

### 8.1. Server Component và UI

```text
Server Component
  -> require active Actor
  -> authorize page.view
  -> load record bằng resolved scope
  -> resolve CapabilitySnapshot cho record
  -> truyền DTO + capability boolean xuống Client Component
  -> Client chỉ render/disable theo capability
```

Client được phép dùng trạng thái presentation như `isDirty`, `isSubmitting` hoặc form validity. Client không được kết hợp permission code để tạo authorization rule mới.

### 8.2. Server Action/application command

```text
Server Action adapter
  -> validate input
  -> application command
  -> load fresh Actor
  -> lock/load target record
  -> authorizeBusinessAction(actor, action, fresh context)
  -> kiểm tra state/version/invariant
  -> write + audit + notification trong transaction
```

Không tin capability từ client và không nhận `allowed: true` từ request.

### 8.3. Query

```text
Actor + BusinessAction
  -> validate action permission
  -> collect all scope grants
  -> normalize scope lattice
  -> compile Prisma where/SQL predicate
  -> compose với filter nghiệp vụ
  -> query
```

List, count và pagination của cùng query phải dùng cùng resolved scope. Dashboard aggregate drift hiện tại được giữ và ghi vào V2, không âm thầm sửa trong V1.

## 9. Kế hoạch triển khai

### Phase 0 — Khóa baseline

- Liệt kê toàn bộ production call site đang dùng `PERMISSIONS`, `hasPermission`, `permissions.includes` và `requirePermissionV2`.
- Gắn mỗi call site vào một `BusinessAction`; không để mục “misc/other”.
- Viết characterization test cho hành vi hiện tại, kể cả những khác biệt UI/server chưa được chốt sửa.
- Viết expected test riêng cho V1-C01 đến V1-C11.
- Lưu snapshot inventory để cuối migration chứng minh không bỏ sót call site.

### Phase 1 — Thêm vocabulary và registry, chưa đổi call site

- Tạo `business-actions.ts` và context map.
- Tạo registry `server-only` với compile-time exhaustiveness.
- Tạo decision/reason code.
- Tạo order scope lattice và normalization thuần.
- Chưa xóa check cũ; build/test phải pass như baseline.

### Phase 2 — Authorization kernel ở chế độ parity

- Implement `authorizeBusinessAction` và `resolveCapabilities`.
- Với luồng không thuộc ngoại lệ, chạy old/new evaluator song song trong test hoặc development diagnostics.
- Mismatch phải fail test; không tự chọn kết quả rộng hơn.
- Với ngoại lệ V1-Cxx, test phải ghi rõ old decision và expected new decision.

### Phase 3 — Migrate server boundary theo vertical slice

Thứ tự:

1. Order list/detail/dashboard query.
2. Order create/basic/delivery/assignment/status/delete.
3. Photo upload/delete.
4. Tracking management.
5. Payment view/update/approval/reconcile/retry/settings.
6. User và role.
7. Notification settings, calendar, vehicle, storage và audit.

Mỗi command chỉ bỏ raw check sau khi business action test tương ứng đã pass.

### Phase 4 — Migrate capability xuống UI

- Server Component tính capability theo actor + target/record.
- Thay các biểu thức `hasPermission(...)` trong Client Component bằng capability props.
- Áp dụng các hiệu chỉnh UI đã chốt: photo delete, transition, retry QR, payment read-only, tracking route, notification nav, user target capability và immutable admin role.
- Không expose toàn bộ registry/policy xuống client bundle.

### Phase 5 — Enforcement và cleanup

- Xóa helper/check permission rời rạc không còn dùng.
- Thêm script CI phát hiện import `PERMISSIONS`/`hasPermission` ngoài allowlist.
- Allowlist chỉ gồm registry permission code, authorization kernel, seed/migration và test contract cần thiết.
- Kiểm tra mọi Server Action và Route Handler nội bộ có authorization boundary rõ.
- Cập nhật architecture docs và sơ đồ business flow sau khi code hoàn tất.

## 10. Test plan bắt buộc

### 10.1. Registry/type test

- Mọi `BusinessAction` có đúng một policy definition.
- Mọi action có context type.
- Không nhận string action tùy ý.
- Không import server registry từ Client Component.

### 10.2. Scope composition

- `VIEW_ENTIRE` bao phủ mọi partial scope.
- `UPDATE_INFOR` giữ global scope hiện tại trong V1.
- `CREATE + UPDATE_DELIVERY` trả hợp creator/assigned/unassigned.
- Hoán vị permission array không đổi kết quả.
- Permission scope rộng không thay thế action permission.
- Custom role có `UPDATE_DELIVERY` hoạt động như delivery queue đã chốt, không phụ thuộc `roleSlug`.

### 10.3. Order và photo

- Delivery actor thấy assigned + unassigned trên list nhưng không mặc nhiên vào detail.
- Claim chỉ nhận unassigned về actor; không claim order của driver khác.
- Coordinator có action permission và global scope không bị scope yếu thu hẹp.
- Reopen đúng ba nhánh quyền đã chốt.
- `DELIVERING/DELIVERED` transition yêu cầu assigned driver.
- Photo delete: uploader hoặc `ORDER.DELETE`, cộng row scope và lock invariant.
- Upload photo giữ đúng permission, ownership và state matrix hiện tại.

### 10.4. Payment

- Legacy update thường yêu cầu creator + `PAYMENT.UPDATE`.
- Approval yêu cầu `PAYMENT.APPROVE`, không yêu cầu creator.
- `PAYMENT.UPDATE` không thay thế `PAYMENT.APPROVE` và ngược lại.
- Retry QR bị ẩn ở UI và bị server deny khi thiếu capability.
- Retry QR kiểm tra payment intent thuộc order trong actor scope.
- Settings viewer nhận read-only; updater thực hiện mutation được.

### 10.5. User và role

- `profile.edit`, `role.assign`, `active_status.update` dùng `USER.UPDATE`.
- `password.reset` chỉ dùng `USER.RESET_PASSWORD`.
- Capability thay đổi theo actor/target.
- Không tự đổi role, tự vô hiệu hóa hoặc tự xóa khi invariant cấm.
- Không gỡ/vô hiệu hóa/xóa admin cuối cùng.
- Không sửa/unassign/delete role slug `admin`.
- Form tổng hợp không commit profile trước rồi mới thất bại ở role/password authorization.

### 10.6. Page/command parity

- Page guard chạy server-side.
- Có URL trực tiếp vẫn bị page action deny đúng.
- Gọi Server Action trực tiếp vẫn bị command action deny dù UI đã ẩn.
- Page view permission không tự trở thành command permission.
- Capability UI và command decision khớp tại cùng snapshot; command vẫn recheck fresh state.

## 11. Acceptance criteria

V1 chỉ hoàn tất khi:

- Có typed catalog và registry exhaustive cho toàn bộ business action trong mục 6.
- Mapping permission nghiệp vụ được quản lý tập trung tại một registry `server-only` trong `src/lib/authorization/`.
- Không còn Client Component tự xây authorization rule từ permission code, trừ allowlist có lý do rõ.
- Mọi mutation nội bộ kiểm tra business action trên server.
- Mọi query nhạy cảm có action permission và scope rõ.
- Scope composition không phụ thuộc thứ tự permission và không để grant hẹp che grant rộng.
- Các call site không thuộc V1-C01…V1-C11 cho kết quả tương đương baseline.
- Các ngoại lệ V1-C01…V1-C11 có test chứng minh hành vi mới đúng quyết định đã chốt.
- `npm run typecheck`, authorization tests, unit tests liên quan, boundary lint và production build pass.
- Có danh sách raw permission references còn lại và lý do allowlist cho từng nhóm.
- Không có thay đổi schema permission code hoặc role assignment ngoài phạm vi tài liệu.

## 12. Rollback và chiến lược commit

- Mỗi vertical slice là một commit độc lập.
- Commit thêm registry/type tách khỏi commit thay call site.
- Mỗi hiệu chỉnh V1-Cxx được tách commit hoặc ít nhất tách test rõ để review được diff hành vi.
- Trong giai đoạn chuyển tiếp, old check chỉ bị xóa sau khi new decision pass parity test.
- Nếu một slice có mismatch ngoài danh sách được duyệt, rollback slice đó; không nới quyền để làm test pass.
- Không dùng feature flag phía client để thay thế server authorization.

## 13. Backlog chuyển sang Plan V2

1. Thống nhất ma trận assign/unassign/reassign theo trạng thái, dự kiến chỉ trước `DELIVERING`.
2. Bỏ `roleSlug` khỏi dashboard aggregate và hợp nhất dashboard với permission-based scope engine.
3. Thay việc dùng `UPDATE_INFOR` làm proxy global scope bằng vocabulary scope rõ nghĩa nếu doanh nghiệp chốt.
4. Server-side field projection thay vì chỉ ẩn cột UI.
5. Đồng bộ audit visibility với order visibility nếu audit không còn global.
6. Thu hẹp realtime channel/payload theo recipient scope.
7. Đồng bộ notification recipient, presentation và permission revocation với authorization decision.
8. Hợp nhất command/entrypoint delivery bị trùng sau khi có parity tests.
9. Chuẩn hóa navigation filter capability với route query capability.
10. Thiết kế composition theo role grant khi triển khai multi-role, tránh ghép action của một grant với scope của grant không được phép ghép.

## 14. Quyết định cuối cùng

V1 chọn mô hình **typed business action + centralized server-only registry + context-aware policy + composable scope + server-resolved UI capability**.

Server luôn là authority cuối cùng. UI dùng cùng vocabulary nhưng chỉ nhận capability đã resolve. Permission set được xét theo phép hợp scope và dominance, không theo first-match. Quyền xem page, quyền thực thi command, row scope, ownership và invariant là các trục độc lập; chỉ được kết hợp theo policy đã đăng ký cho đúng nghiệp vụ.
