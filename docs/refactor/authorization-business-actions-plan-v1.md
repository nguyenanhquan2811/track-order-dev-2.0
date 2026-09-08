# Plan V1 — Tập trung phân quyền theo nghiệp vụ

> Dự án: Track Order Status App  
> Ngày chốt: 2026-09-05  
> Trạng thái: **Đã triển khai; inventory nghiệm thu tại `authorization-v1-inventory.md`**
> Phạm vi: RBAC của người dùng nội bộ từ Server Component, UI capability đến Server Action/application command

## 1. Kết luận

V1 thay các biểu thức kiểm tra permission rời rạc bằng một vocabulary nghiệp vụ có type và một registry ánh xạ tập trung. Mỗi nơi cần phân quyền truyền `BusinessAction` cùng context nghiệp vụ vào authorization kernel; kernel trả về một decision duy nhất để:

- Server Component bảo vệ route và chuẩn bị capability cho UI.
- UI chỉ render theo capability server đã cấp, không tự diễn giải permission.
- Server Action/application command bắt buộc đánh giá lại cùng business action trên dữ liệu mới nhất.
- Query áp dụng scope được hợp nhất từ các grant tương thích với đúng business action đang xét.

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
├── subject.ts
│   └── AuthorizationSubject tối thiểu; không import ngược modules/authz
├── business-policy-registry.server.ts
│   └── SINGLE SOURCE OF TRUTH ánh xạ mọi BusinessAction
├── authorize-business-action.server.ts
│   └── evaluate/require business action, chỉ chạy server
├── resolve-capabilities.server.ts
│   └── Tính capability snapshot đơn lẻ hoặc theo batch cho Server Component
├── decision.ts
│   └── AuthorizationDecision, reason code và kiểu scope
├── scopes/
│   └── order-scope.server.ts
│       └── Hợp nhất scope tương thích với action và compile sang predicate
└── policies/
    ├── order-status-policy.server.ts
    ├── order-delivery-policy.server.ts
    ├── order-photo-policy.server.ts
    ├── payment-policy.server.ts
    ├── user-policy.server.ts
    └── role-policy.server.ts

src/modules/authz/
├── server/
│   └── Tiếp tục chịu trách nhiệm load fresh Actor/session
└── policies/
    └── Legacy adapter tạm thời; chỉ được import lib, không được lib import ngược
```

Quy tắc tổ chức:

- Chỉ `business-actions.ts` chứa constant/type an toàn để import ngoài server.
- Registry và evaluator phải có `import "server-only"`.
- Mapping của tất cả business action nằm trong đúng một registry.
- Policy phức tạp nằm dưới `src/lib/authorization/policies/`; registry trỏ rõ action tới policy đó.
- Client Component không import registry, evaluator, Actor hoặc `PERMISSIONS` để tự suy luận quyền.
- `src/permissions/registry.ts` tiếp tục là registry của permission code; registry mới quản lý ý nghĩa nghiệp vụ.
- `src/lib/authorization` không được import `src/modules/authz`; `AuthorizationSubject` là structural type tối thiểu và Actor hiện tại phải tương thích với type này.
- `src/modules/authz` có thể import kernel mới trong giai đoạn chuyển tiếp, nhưng chiều import ngược lại bị cấm để tránh cycle.
- Policy evaluator không query database. Adapter/query/command batch-load context trước, sau đó policy đánh giá thuần trên subject + context.

### 3.3. Type contract mục tiêu

Đây là contract định hướng rút gọn, tên cuối cùng có thể được tinh chỉnh khi triển khai nhưng không được làm thay đổi semantics đã chốt. Implementation thật phải khai báo toàn bộ action ở mục 6, không chỉ các action minh họa trong snippet:

```ts
export const BUSINESS_ACTIONS = {
  DASHBOARD: {
    PAGE_VIEW: "dashboard.page.view",
    ORDER_METRICS_READ: "dashboard.order_metrics.read",
    RECENT_ORDERS_READ: "dashboard.recent_orders.read",
  },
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

export interface AuthorizationSubject {
  id: number;
  isActive: boolean;
  roleSlug: string | null;
  permissions: readonly string[];
}

export type BusinessActionContextMap = {
  "dashboard.page.view": undefined;
  "dashboard.order_metrics.read": DashboardRangeContext;
  "dashboard.recent_orders.read": DashboardRangeContext;
  "order.delivery.claim": OrderAssignmentContext;
  "order.status.transition": OrderTransitionContext;
  "payment.provider_request.retry": PaymentProviderRequestContext;
  "user.role.assign": UserRoleAssignmentContext;
  // Mọi action trong registry phải có context tương ứng.
};

export function authorizeBusinessAction<A extends BusinessAction>(
  subject: AuthorizationSubject,
  action: A,
  context: BusinessActionContextMap[A],
): AuthorizationDecision<A>;
```

`permissions` trong subject giữ kiểu `readonly string[]` vì dữ liệu được load từ database/session; evaluator chỉ match các `PermissionCode` đã biết và bỏ qua code lạ. Không ép kiểu toàn bộ dữ liệu runtime thành `PermissionCode[]`. `BusinessActionContextMap` trong implementation phải exhaustive tương ứng với `BusinessAction`.

Registry phải giữ được quan hệ type giữa từng action và context, không dùng một `BusinessPolicyDefinition` không generic cho toàn bộ key:

```ts
type BusinessPolicyRegistry = {
  [A in BusinessAction]: BusinessPolicyDefinition<
    A,
    BusinessActionContextMap[A]
  >;
};

export const BUSINESS_POLICY_REGISTRY = {
  // ...exhaustive definitions
} satisfies BusinessPolicyRegistry;
```

Compilation phải thất bại nếu thêm action nhưng quên mapping, dùng sai context hoặc gắn nhầm policy giữa hai action.

Permission requirement trong registry phải là cấu trúc typed (`allOf`, `anyOf`, `activeActor` hoặc policy contextual), không phải chuỗi biểu thức được parse lúc runtime. Nhờ vậy các mapping như `ORDER.VIEW OR ORDER.UPDATE_DELIVERY`, điều kiện assign cần nhiều permission và action chỉ yêu cầu active actor đều có semantics rõ. `activeActor` không đồng nghĩa public; anonymous subject vẫn bị deny.

### 3.4. Decision contract

```ts
type AuthorizationDecision<A extends BusinessAction = BusinessAction> = {
  action: A;
  allowed: boolean;
  reasonCode?: AuthorizationReasonCode;
  matchedPermissions: readonly PermissionCode[];
  scope: ResolvedScope;
};

type ResolvedScope =
  | { kind: "not_applicable" }
  | { kind: "all" }
  | { kind: "order"; predicate: OrderScopePredicate };
```

- UI chỉ nhận boolean/capability cần thiết, không nhận lý do nội bộ hoặc matched grant.
- Server log có thể dùng `reasonCode`; không đưa permission code nhạy cảm vào error cho user.
- `allowed` của UI không có giá trị bảo mật sau thời điểm render; command luôn đánh giá lại.

### 3.5. I/O boundary và batch capability

Authorization policy phải deterministic và không tự query database:

```text
Page/query/command adapter
  -> load fresh actor
  -> batch-load target/context cần thiết
  -> gọi pure policy evaluator
  -> nhận decision/capability
```

- Trang danh sách không được gọi một async policy có database I/O cho từng row/action.
- `resolveCapabilitiesBatch()` nhận nhiều context đã load và trả capability theo target ID.
- Dữ liệu dùng chung như `activeAdminCount`, danh sách role hoặc order scope được load một lần cho cả batch.
- Capability UI có thể dùng snapshot đã batch-load; command vẫn lock/load lại target và đánh giá trong transaction khi thực thi.
- Các invariant cạnh tranh như “admin cuối cùng” phải tiếp tục được tính lại trong transaction `Serializable` (và retry/fail theo contract hiện tại); snapshot dùng cho UI không được dùng để authorize mutation.
- Nếu policy cần dữ liệu chưa có trong context, policy trả lỗi context không đầy đủ và fail closed; policy không được tự query ngầm.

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
| V1-C05 | Payment settings có read-only mode | `PAYMENT.SETTINGS_VIEW` chỉ xem; các control mutation yêu cầu `PAYMENT.SETTINGS_UPDATE`; command tiếp tục enforce server-side. |
| V1-C06 | Tracking page và navigation đồng bộ | Route tạo tracking được guard bằng `ORDER.VIEW_DETAIL_PUBLIC`; command vẫn kiểm tra lại permission và order scope. |
| V1-C07 | Notification preference cá nhân hiện cho mọi active actor | Navbar không yêu cầu `ORDER.VIEW`; page/action vẫn chỉ truy cập preference của chính actor. |
| V1-C08 | User action tách capability theo actor và target | `profile.edit`, `role.assign`, `active_status.update` dùng `USER.UPDATE`; `password.reset` dùng `USER.RESET_PASSWORD`; giữ các invariant self/admin/last-admin. |
| V1-C09 | Role admin bất biến | Không update tên, mô tả, permission; không unassign hàng loạt; không delete role có slug `admin`. UI và server cùng dùng policy. |
| V1-C10 | Delivery queue dựa trên permission, không dựa vào tên role | `ORDER.UPDATE_DELIVERY` là một nhánh action permission hợp lệ của `order.list.view`, kể cả khi thiếu `ORDER.VIEW`. Actor thấy đơn chưa phân công và đơn gán cho mình trên list, được claim về mình; quyền này không tự cấp quyền xem detail. |
| V1-C11 | Hợp nhất scope từ toàn bộ tập quyền theo action | Scope là hợp của mọi grant tương thích với action; `ALL` bao phủ scope hẹp; kết quả không phụ thuộc thứ tự permission và scope delivery queue không rò sang action khác. |
| V1-C12 | Khóa semantics của order detail | `order.detail.view` cần `ORDER.VIEW_DETAIL`; global grant thấy mọi order, creator grant thấy order mình tạo, delivery grant chỉ thấy order đã gán cho mình và không thấy unassigned. |
| V1-C13 | Tách form quản lý user theo sub-action | Profile, role, password và active status có submit/action độc lập; không còn commit profile trước khi role/password bị deny hoặc lỗi. |

Không được mở rộng danh sách này trong lúc triển khai nếu chưa cập nhật tài liệu và được duyệt lại.

## 5. Permission và scope là hai trục độc lập

### 5.1. Trình tự đánh giá

Authorization kernel thực hiện theo thứ tự:

1. Xác thực subject tồn tại và đang active.
2. Tra registry bằng business action do server chọn; không nhận action từ request/client.
3. Kiểm tra action permission của business action.
4. Chọn các scope grant được policy của action cho phép tham gia.
5. Hợp nhất và normalize các compatible scope grant.
6. Kiểm tra record có thuộc resolved scope hay không.
7. Áp dụng ownership và invariant riêng của action.
8. Trả decision; mặc định deny nếu thiếu mapping/context hoặc policy lỗi.

Scope rộng không thay thế action permission. Ví dụ subject chỉ có `ORDER.VIEW_ENTIRE` có thể xem toàn bộ order nhưng không được claim order nếu thiếu `ORDER.UPDATE_DELIVERY`.

### 5.2. Scope không phải thuộc tính toàn cục của actor

Không tạo một `actorOrderScope` rồi tái sử dụng cho mọi nghiệp vụ. Scope luôn được resolve theo action:

```ts
resolveScope(subject, action, context)
```

Registry của mỗi action phải khai báo `compatibleScopeGrants`. Chỉ các grant trong danh sách này được hợp nhất. Điều này ngăn scope `UNASSIGNED` của delivery queue vô tình mở rộng payment approval, delete, tracking hoặc các command không liên quan.

Ví dụ:

```text
PAYMENT.APPROVE + ORDER.UPDATE_DELIVERY

payment.approval.decide
  -> action permission: PAYMENT.APPROVE
  -> không tự nhận UNASSIGNED chỉ vì có UPDATE_DELIVERY
  -> dùng đúng scope policy đã đăng ký cho payment approval

order.delivery.claim
  -> action permission: ORDER.UPDATE_DELIVERY
  -> compatible scope gồm UNASSIGNED và các global grant
```

Nếu cần giữ generic row-access semantics hiện tại cho một action, action đó phải khai báo rõ policy tương thích; không được kế thừa ngầm từ toàn bộ permission set.

### 5.3. Scope grant vocabulary của order trong V1

| Scope grant | Predicate | Nguồn permission hiện tại | Phạm vi sử dụng |
|---|---|---|---|
| `ALL` | Không giới hạn row | `ORDER.VIEW_ENTIRE`; `ORDER.UPDATE_INFOR` theo semantics V1 | Chỉ action policy cho phép global scope |
| `CREATED_BY_ACTOR` | `createdById = subject.id` | `ORDER.CREATE` hoặc relationship policy hiện tại | List/detail/action đã đăng ký |
| `ASSIGNED_TO_ACTOR` | `deliveryPersonId = subject.id` | `ORDER.UPDATE_DELIVERY` hoặc relationship policy hiện tại | List, detail được phép và delivery command |
| `UNASSIGNED` | `deliveryPersonId IS NULL` | `ORDER.UPDATE_DELIVERY` | Chỉ delivery queue/list và claim trong V1 |
| `RELATED_TO_ACTOR` | Creator hoặc assignee | Legacy fallback ở một số call site | Chỉ action ghi rõ cần giữ legacy behavior |

Quy tắc normalize trong phạm vi một action:

- Nếu compatible grants có `ALL`, kết quả là `ALL`.
- Các scope tương thích nhưng không bao hàm nhau được hợp bằng `OR`.
- Không dùng first-match `if/else` để chọn một permission đại diện.
- Không dựa vào thứ tự phần tử trong `subject.permissions`.
- Scope grant không nằm trong allowlist của action bị bỏ qua, không được phép làm rộng decision.

Ví dụ cho `order.list.view`:

```text
CREATE + UPDATE_DELIVERY
=> createdById = subject.id
   OR deliveryPersonId = subject.id
   OR deliveryPersonId IS NULL

UPDATE_DELIVERY + VIEW_ENTIRE
=> scope ALL

VIEW_ENTIRE không có UPDATE_DELIVERY
=> xem được ALL, nhưng không được claim/assign
```

### 5.4. Delivery queue và order detail đã chốt

```text
Subject có ORDER.UPDATE_DELIVERY
    ├── Có thể mở list qua nhánh delivery của order.list.view
    ├── List thấy đơn chưa phân công
    ├── List thấy đơn đã gán cho bản thân
    ├── Có thể claim đơn chưa phân công về chính mình
    └── Không mặc nhiên có order.detail.view
```

`order.detail.view` có contract riêng:

```text
Action permission: ORDER.VIEW_DETAIL

Compatible scopes:
  VIEW_ENTIRE / UPDATE_INFOR -> ALL theo semantics V1
  creator relationship       -> CREATED_BY_ACTOR
  delivery relationship      -> ASSIGNED_TO_ACTOR

UNASSIGNED không phải compatible scope của order.detail.view.
```

Do đó subject có `VIEW_DETAIL + UPDATE_DELIVERY` chỉ mở detail của order đã gán cho mình, không mở detail của order unassigned. Đây là hiệu chỉnh V1-C12 để loại bỏ khác biệt giữa order detail và payment detail hiện tại.

`roleSlug === "delivery"` không được dùng để quyết định delivery queue, detail hoặc command scope; quyền delivery đến từ permission set. Ngoại lệ legacy còn lại trong V1 phải được ghi tên theo action: `dashboard.order_metrics.read` tiếp tục dùng `rawVisibility()` có nhánh `roleSlug` để giữ số liệu hiện tại, còn slug `admin` tiếp tục tham gia system-admin invariant. Việc bỏ `roleSlug` khỏi dashboard được để ở V2.

### 5.5. Baseline tương thích giữa action và order scope

Bảng này khóa các quan hệ chính để implementation không tự hiểu cụm “order scope hiện tại” theo một helper toàn cục:

| Business action/nhóm action | Action permission | Scope/predicate được phép tham gia | Scope bị loại rõ ràng |
|---|---|---|---|
| `order.list.view` | `ORDER.VIEW OR ORDER.UPDATE_DELIVERY` | `ALL`; creator; assigned; `UNASSIGNED` chỉ từ `UPDATE_DELIVERY` | Không có |
| `order.detail.view` | `ORDER.VIEW_DETAIL` | `ALL`; creator; assigned | `UNASSIGNED` chỉ đến từ `UPDATE_DELIVERY` |
| `order.delivery.claim` | `ORDER.UPDATE_DELIVERY` | `ALL` hoặc target đang `UNASSIGNED`; target luôn được gán về chính actor | Creator đơn thuần không cho claim order đã gán người khác |
| `order.delivery.unclaim/reassign/vehicle.update` theo nhánh delivery | `ORDER.UPDATE_DELIVERY` | `ALL` hoặc assigned-to-actor; giữ state/target invariant từng action | `UNASSIGNED` không dùng ngoài action claim |
| `order.delivery.assign` người khác | `ORDER.UPDATE_DELIVERY` và `UPDATE_INFOR OR VIEW_ENTIRE` | `ALL`; giữ actor/target/state invariant | Scope delivery hẹp không đủ để assign người khác |
| Basic info, status, delete và photo delete | Permission riêng của action | `ALL` hoặc quan hệ creator/assignee theo legacy action policy | `UNASSIGNED` không được kế thừa chỉ vì actor có `UPDATE_DELIVERY` |
| `payment.status.update` | `PAYMENT.UPDATE` | Creator của order; global scope không thay thế creator invariant | Assigned hoặc `UNASSIGNED` |
| Approval, reconcile và provider retry | Permission riêng của action | `ALL` hoặc quan hệ creator/assignee theo legacy action policy | `UNASSIGNED` không được kế thừa từ delivery queue |
| Tracking link create/revoke | `ORDER.VIEW_DETAIL_PUBLIC` | `ALL` hoặc quan hệ creator/assignee theo legacy tracking policy | `UNASSIGNED` không được kế thừa từ delivery queue |

`ALL` ở bảng trên chỉ tồn tại khi action policy cho phép grant global tương ứng như `VIEW_ENTIRE`/`UPDATE_INFOR`; nó không tự cấp action permission. “Quan hệ creator/assignee” được đánh giá từ target context sau khi action permission đã pass, không phải một permission độc lập. Mọi action trong mục 6 phải có compatibility definition cụ thể trong registry; bảng này là baseline bắt buộc cho các nhóm có order row scope.

## 6. Danh mục business action V1

Danh mục dưới đây là contract migration. Khi triển khai phải đối chiếu lại từng call site và thêm test trước khi xóa check cũ.

### 6.1. Route, dashboard và navigation

| Business action | Permission/auth hiện tại | Scope/context | Quyết định V1 |
|---|---|---|---|
| `dashboard.page.view` | `ORDER.VIEW` | Không có row context | Bảo vệ page và navigation dashboard. |
| `dashboard.order_metrics.read` | `ORDER.VIEW`, cùng permission với page | Giữ `rawVisibility()` legacy của aggregate | Query tự enforce action; tách action riêng để V1 không âm thầm sửa dashboard drift. |
| `dashboard.recent_orders.read` | `ORDER.VIEW`, cùng permission với page | Giữ `buildOrderVisibilityWhere()` hiện tại | Query tự enforce action; tách khỏi metrics, V2 mới hợp nhất hai scope. |
| `order.list.view` | `ORDER.VIEW OR ORDER.UPDATE_DELIVERY` | Hợp scope tương thích với action | Page, API và nav dùng cùng action; áp dụng V1-C10. |
| `order.detail.view` | `ORDER.VIEW_DETAIL` | Global → all; creator → created; delivery → assigned; không gồm unassigned | Tách độc lập với mutation action; áp dụng V1-C12. |
| `order.create.page.view` | `ORDER.CREATE` | Không có row context | Page và nút tạo dùng cùng action. |
| `order.delivery.assignee_options.view` | `ORDER.UPDATE_DELIVERY AND (ORDER.UPDATE_INFOR OR ORDER.VIEW_ENTIRE)` | Danh sách user active có quyền delivery | Query tự enforce action; không chỉ dựa vào việc caller đã ẩn dropdown. |
| `vehicle.options.view` | `ORDER.UPDATE_INFOR OR ORDER.UPDATE_DELIVERY` | Chỉ danh sách vehicle active dùng trong order form | Tách khỏi quyền quản trị toàn bộ vehicle catalog. |
| `navigation.order.action_needed.view` | `ORDER.UPDATE_INFOR` | Chỉ quyết định hiện menu/filter | Không tạo thêm row scope. |
| `navigation.order.incomplete_own.view` | `ORDER.UPDATE_STATUS` và giữ điều kiện ẩn hiện tại khi có `UPDATE_INFOR` | Chỉ quyết định hiện menu/filter | Ghi rõ mapping để catalog exhaustive; không thay route query. |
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

Các menu filter như “Đơn cần cập nhật” và “Đơn chưa hoàn thành” là navigation capability riêng; V1 không tự biến chúng thành row authorization mới.

Mục 6.1 đồng thời là index cho route/query. Action được nhắc lại ở bảng domain phía dưới, như `payment.settings.view` hoặc `audit.order_history.view`, vẫn là **cùng một key và đúng một policy definition** trong registry, không phải hai mapping độc lập.

### 6.2. Order read và field presentation

| Business action | Permission expression hiện tại | Ghi chú V1 |
|---|---|---|
| `order.list.field.delivery_info.view` | `VIEW_ENTIRE OR CREATE` | Giữ đúng biểu thức UI hiện tại. |
| `order.list.field.status.view` | `VIEW_ENTIRE OR CREATE OR UPDATE_STATUS` | Giữ đúng biểu thức UI hiện tại. |
| `order.list.field.payment_status.view` | `VIEW_ENTIRE OR PAYMENT.VIEW` | V1 chỉ quản lý presentation, chưa project field khỏi payload. |
| `order.list.field.creator.view` | `VIEW_ENTIRE` | Giữ hiện trạng. |
| `order.list.field.delivery_person.view` | `CREATE OR UPDATE_INFOR OR VIEW_ENTIRE` | Giữ hiện trạng. |
| `order.list.field.created_at.view` | `VIEW_ENTIRE OR CREATE` | Giữ hiện trạng. |
| `order.list.field.dispatch_note.view` | `UPDATE_INFOR OR UPDATE_DELIVERY` | Hiển thị cột ghi chú điều phối trên bảng danh sách đơn hàng. |

Việc UI ẩn field không được xem là data security. Server-side field projection là hạng mục V2.

### 6.3. Order command

| Business action | Action permission | Scope/ownership/invariant |
|---|---|---|
| `order.create` | `ORDER.CREATE` | Không có existing-row scope; giữ validation hiện tại. |
| `order.basic_info.update` | `ORDER.UPDATE_BASIC` | `ALL` hoặc quan hệ creator/assignee theo legacy policy; không nhận `UNASSIGNED` từ delivery queue; giữ version và field validation. |
| `order.delivery.address.update` | `ORDER.UPDATE_INFOR` | `UPDATE_INFOR` giữ global scope hiện tại. |
| `order.delivery.dispatch_note.update` | `ORDER.UPDATE_INFOR` | `UPDATE_INFOR` giữ global scope hiện tại. |
| `order.delivery.vehicle.update` | `ORDER.UPDATE_INFOR OR ORDER.UPDATE_DELIVERY` | Nhánh `UPDATE_INFOR` dùng global scope; nhánh delivery chỉ dùng assigned-to-actor, không dùng `UNASSIGNED`. |
| `order.delivery.claim` | `ORDER.UPDATE_DELIVERY` | Order chưa phân công; gán cho actor; không yêu cầu detail permission. |
| `order.delivery.unclaim` | `ORDER.UPDATE_DELIVERY` | Actor là assignee hiện tại, trừ actor có global coordinator scope. |
| `order.delivery.assign` | `ORDER.UPDATE_DELIVERY` | Assign người khác chỉ khi đồng thời có `UPDATE_INFOR OR VIEW_ENTIRE`; dùng global scope. |
| `order.delivery.reassign` | `ORDER.UPDATE_DELIVERY` | Assigned-to-actor hoặc global scope; giữ state lock và actor/target validation hiện tại. |
| `order.status.transition` | Policy theo from/to status | `ALL` hoặc quan hệ creator/assignee theo action policy; không nhận `UNASSIGNED` từ delivery queue. Permission, state machine, assignment, evidence và version đều ở server. |
| `order.status.reopen` | Creator + `CREATE`, hoặc `UPDATE_INFOR`, hoặc `VIEW_ENTIRE` | Chỉ `CANCELLED -> CREATED`; scope là creator hoặc global; `CANCELLED` không bị coi là trạng thái bất biến. |
| `order.delete` | `ORDER.DELETE` | `ALL` hoặc quan hệ creator/assignee theo legacy policy; không nhận `UNASSIGNED` từ delivery queue; giữ version và financial/provider invariants. |

Ma trận trạng thái assign/unassign ở list, detail và command được đưa vào registry theo checkpoint hiện tại. V1 không ép thành một state matrix mới nếu kết quả khác hiện trạng; mục tiêu “chỉ đổi tài xế trước `DELIVERING`” để V2.

### 6.4. Photo và upload

| Business action | Permission/ownership | Invariant |
|---|---|---|
| `order.delivery_photo.upload` | `ORDER.UPDATE_DELIVERY` và actor là assignee | Giữ rule theo `PREPARED`, `DELIVERING`, `SELF_PICKUP` và photo type. |
| `order.payment_photo.upload` | `PAYMENT.UPDATE`; creator hoặc actor có `VIEW_ENTIRE/UPDATE_INFOR` | Không upload khi payment đã `PAID`. |
| `order.photo.delete` | Actor thuộc `ALL` hoặc quan hệ creator/assignee và `(uploader OR ORDER.DELETE)` | Không nhận `UNASSIGNED` từ delivery queue; giữ khóa delivery photo sau `DELIVERED` và evidence tối thiểu ở `AWAIT_APPROVAL/PAID`. |

Issue upload URL, finalize và discard phải dùng cùng business action/photo context; không chỉ tin loại ảnh do client gửi.

### 6.5. Tracking nội bộ

| Business action | Permission | Scope/invariant |
|---|---|---|
| `tracking.link.create` | `ORDER.VIEW_DETAIL_PUBLIC` | `ALL` hoặc quan hệ creator/assignee theo legacy tracking policy; không nhận `UNASSIGNED` từ delivery queue; giữ expiry và order state hiện tại. |
| `tracking.link.revoke` | `ORDER.VIEW_DETAIL_PUBLIC` | Cùng action-scoped order visibility với create. |

Public tracking bằng opaque token tiếp tục dùng token scope, expiry và revocation riêng; không đưa public visitor vào Actor/RBAC registry.

Route quản lý tracking hiện là Client Component nên V1 phải tách boundary:

```text
src/app/(dashboard)/generateLinkTracking/page.tsx
  -> Server Component, authorize tracking.manage.page.view

src/app/(dashboard)/generateLinkTracking/GenerateLinkTrackingClient.tsx
  -> Client Component giữ form state, clipboard và confirm dialog
```

Không import evaluator `server-only` vào Client Component.

### 6.6. Payment

| Business action | Permission | Scope/invariant |
|---|---|---|
| `payment.operations.view` | `PAYMENT.VIEW OR PAYMENT.TRANSACTION_VIEW` | `ALL` hoặc quan hệ creator/assignee; chỉ bảo vệ dữ liệu xem, không làm prerequisite cho command capability độc lập. |
| `payment.transaction.view` | `PAYMENT.TRANSACTION_VIEW` | Chỉ dữ liệu transaction được query cho capability này. |
| `payment.transaction.raw.view` | `PAYMENT.TRANSACTION_RAW_VIEW` | Giữ raw-data presentation hiện tại. |
| `payment.evidence.view` | `PAYMENT.VIEW_DETAIL` | Giữ projection hiện tại. |
| `payment.status.update` | `PAYMENT.UPDATE` và actor là order creator | Scope creator; global grant không thay thế creator invariant. Chỉ luồng legacy không phải approval; áp dụng V1-C03. |
| `payment.approval.decide` | `PAYMENT.APPROVE` | Không yêu cầu creator hoặc `PAYMENT.VIEW`; dùng `ALL` hoặc quan hệ creator/assignee, không nhận `UNASSIGNED`; giữ `AWAIT_APPROVAL`, intent/evidence/version invariant. |
| `payment.review_case.link` | `PAYMENT.APPROVE` | Dùng action-scoped order visibility; giữ review/order matching policy hiện tại. |
| `payment.transaction.reconcile` | `PAYMENT.RECONCILE` | Dùng action-scoped order visibility; giữ allocation invariant hiện tại. |
| `payment.provider_request.retry` | `PAYMENT.UPDATE` | Server load payment intent + order; dùng `ALL` hoặc quan hệ creator/assignee, không nhận `UNASSIGNED`; kiểm tra trạng thái request trước update. |
| `payment.settings.view` | `PAYMENT.SETTINGS_VIEW` | Read-only nếu thiếu update. |
| `payment.settings.update` | `PAYMENT.SETTINGS_UPDATE` | Update policy, tạo tài khoản, default và active state. |

UI không dùng `PAYMENT.UPDATE` làm điều kiện thay thế cho `PAYMENT.APPROVE`, và ngược lại. Container thanh toán được render nếu actor có capability xem **hoặc** ít nhất một child command capability trên order; không được đặt nút duyệt/retry sau một prerequisite `PAYMENT.VIEW` không tồn tại ở server policy.

Business action của payment transition phải do server phân loại sau khi đã lock/load order. Client chỉ gửi intent nghiệp vụ như `toPayment`, không được gửi action key để tự chọn policy:

```ts
function classifyPaymentTransition(
  fromPayment: PaymentStatus,
  toPayment: PaymentStatus,
): typeof BUSINESS_ACTIONS.PAYMENT.STATUS_UPDATE
  | typeof BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE {
  return fromPayment === PaymentStatus.AWAIT_APPROVAL &&
    (toPayment === PaymentStatus.PAID || toPayment === PaymentStatus.NOT_CONFIRMED)
      ? BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE
      : BUSINESS_ACTIONS.PAYMENT.STATUS_UPDATE;
}
```

- Classifier là hàm server-owned/pure và có test cho mọi cặp transition hợp lệ.
- Command gọi classifier bằng trạng thái fresh trong transaction rồi mới authorize.
- UI nhận capability theo từng `toPayment`, không chỉ một boolean `canUpdatePayment` chung.
- Người tạo có `PAYMENT.UPDATE` không được thấy/submit nhánh từ chối `AWAIT_APPROVAL` nếu thiếu `PAYMENT.APPROVE`.
- `BusinessAction` và `allowed` không bao giờ là field hợp lệ trong request từ client.

### 6.7. User

| Business action | Permission | Actor/target invariant |
|---|---|---|
| `user.create` | `USER.UPDATE` (`user:update:infor`) | Chỉ admin được tạo user mang role admin. |
| `user.profile.edit` | `USER.UPDATE` | Capability nhận actor và target; self-edit cũng cần permission này theo quyết định V1. |
| `user.role.assign` | `USER.UPDATE` | Không đổi role của chính mình; chỉ admin gán role admin; không gỡ admin cuối cùng. |
| `user.password.reset` | `USER.RESET_PASSWORD` | Không dùng `USER.UPDATE`; capability vẫn nhận target context. |
| `user.active_status.update` | `USER.UPDATE` | Không tự vô hiệu hóa; không vô hiệu hóa admin cuối cùng. |
| `user.delete` | `USER.DELETE` | Không tự xóa; không xóa admin cuối cùng; giữ FK/integrity check. |

V1 không tiếp tục dùng một submit tổng hợp cho profile, role và password. UI được tách thành các control/submit độc lập:

```text
Thông tin cá nhân -> user.profile.edit
Vai trò           -> user.role.assign
Đặt lại mật khẩu  -> user.password.reset
Trạng thái active -> user.active_status.update
Xóa user          -> user.delete
```

- Actor chỉ có `USER.RESET_PASSWORD` vẫn mở được đúng control đặt lại mật khẩu mà không cần `USER.UPDATE`.
- Mỗi request chỉ gọi đúng một command và đúng một business action.
- Không dùng capability `profile.edit` để ngầm cho phép assign role hoặc reset password.
- `updateUserFromEditorAction` được deprecate khỏi UI trong V1. Chỉ xóa adapter cũ sau khi xác nhận không còn caller; nếu còn caller tương thích thì adapter phải fail closed và không được thực hiện chuỗi write không atomic.
- `activeAdminCount` dùng để render capability chỉ là snapshot. `role.assign` và `active_status.update` phải load lại target/count trong transaction `Serializable`, giữ xử lý serialization conflict hiện tại để hai request đồng thời không thể cùng loại bỏ admin cuối cùng.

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
  -> phân loại action từ intent + fresh state bằng code server-owned
  -> authorizeBusinessAction(subject, serverOwnedAction, fresh context)
  -> kiểm tra domain state/version/evidence còn lại
  -> write + audit + notification trong transaction
```

Ownership và authorization invariant nằm trong policy decision; state machine, optimistic version và các điều kiện toàn vẹn mutation vẫn được command kiểm tra. Không tin capability từ client, không nhận `allowed: true` hoặc business action từ request. Với action động như payment transition, server chỉ phân loại sau khi đã load trạng thái hiện tại trong transaction.

Command legacy có thể chứa nhiều thay đổi trong một request, ví dụ `updateDeliveryFromPanel` đồng thời đổi address, vehicle và delivery person. V1 không tạo một action rộng để bao phủ request này:

1. Server classifier xác định toàn bộ sub-action từ các field thực sự hiện diện trong input đã parse; không dùng action do client gửi.
2. Đánh giá **tất cả** sub-action trên cùng locked target/context trước write đầu tiên.
3. Chỉ write khi mọi decision đều allow; một sub-action bị deny phải khiến toàn request fail mà không có partial update.
4. Mapping field → sub-action có characterization test; permission vẫn chỉ được resolve trong centralized registry.

Riêng form user đã chốt tách request theo V1-C13. Batch upload nhiều ảnh có thể giữ một request nhưng phải authorize mọi item/context trước khi cấp URL hoặc finalize.

### 8.3. Query

```text
Actor + BusinessAction
  -> validate action permission
  -> select compatible scope grants registered for this action
  -> normalize the action-scoped lattice
  -> compile Prisma where/SQL predicate
  -> compose với filter nghiệp vụ
  -> query
```

List, count và pagination của cùng query phải dùng cùng resolved scope. Dashboard giữ hai data action riêng (`dashboard.order_metrics.read` và `dashboard.recent_orders.read`) để bảo toàn drift hiện tại; V2 mới hợp nhất chúng.

Mọi exported query trả dữ liệu nhạy cảm phải nhận subject/decision và tự đánh giá business action tương ứng, hoặc được giữ private bên trong một authorized application service. Không dựa duy nhất vào thứ tự “page đã guard trước rồi mới gọi query”. Các helper cùng page có thể dùng lại cùng action (`user.list.view` cho user/role-option data hiện đang tải trên trang user, `role.list.view` cho role/permission catalog), nhưng boundary phải thể hiện bằng code và test.

## 9. Kế hoạch triển khai

### Phase 0 — Khóa baseline

- Liệt kê toàn bộ production call site đang dùng `PERMISSIONS`, `AUTHZ_PERMISSIONS`, `hasPermission`, `hasAnyPermission`, `permissions.includes` và `requirePermissionV2`.
- Sinh danh sách value từ permission registry rồi tìm từng raw string literal trong TypeScript/TSX, Prisma filter, raw SQL, seed, migration và configuration.
- Rà riêng `permission.code`, session/JWT claims, realtime token/RLS, notification catalog/rule và truy vấn tìm user theo permission.
- Phân biệt permission code nội bộ với public tracking scopes có chuỗi giống permission; không thay public scope bằng RBAC action.
- Gắn mỗi call site vào một `BusinessAction`; không để mục “misc/other”.
- Viết characterization test cho hành vi hiện tại, kể cả những khác biệt UI/server chưa được chốt sửa.
- Viết expected test riêng cho V1-C01 đến V1-C13.
- Lưu snapshot inventory để cuối migration chứng minh không bỏ sót call site.

### Phase 1 — Thêm vocabulary và registry, chưa đổi call site

- Tạo `business-actions.ts` và context map.
- Tạo registry `server-only` với compile-time exhaustiveness.
- Tạo decision/reason code.
- Tạo action-scoped order scope lattice, compatibility allowlist và normalization thuần.
- Mỗi action có row context phải khai báo cụ thể compatible scope grants; cấm fallback sang một global `actorOrderScope`.
- Định nghĩa `AuthorizationSubject` trong lib; cấm lib import ngược `modules/authz`.
- Thêm boundary/cycle test cho chiều dependency mới.
- Chưa xóa check cũ; build/test phải pass như baseline.

### Phase 2 — Authorization kernel ở chế độ parity

- Implement pure evaluator, `authorizeBusinessAction`, `resolveCapabilities` và `resolveCapabilitiesBatch`.
- Với luồng không thuộc ngoại lệ, chạy old/new evaluator song song trong test hoặc development diagnostics.
- Mismatch phải fail test; không tự chọn kết quả rộng hơn.
- Với ngoại lệ V1-Cxx, test phải ghi rõ old decision và expected new decision.
- Đo query count của list/user/photo capability để ngăn N+1 trước khi migrate UI.

### Phase 3 — Migrate server boundary theo vertical slice

Thứ tự:

1. Order list/detail query; dashboard page, metrics và recent orders được migrate thành ba action riêng.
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
- Áp dụng các hiệu chỉnh UI đã chốt: photo delete, transition, retry QR, payment read-only, tracking route, notification nav, user target capability, các submit user độc lập và immutable admin role.
- Navbar và orders page dùng `order.list.view`, để nhánh `ORDER.UPDATE_DELIVERY` vào được delivery queue dù không có `ORDER.VIEW`; detail vẫn dùng action riêng.
- Payment container được quyết định từ tập child capabilities, không dùng `PAYMENT.VIEW` để che command mà server cho phép bằng permission khác.
- Tách tracking Server Component/Client Component trước khi thêm page guard.
- Không expose toàn bộ registry/policy xuống client bundle.

Phase 3 và Phase 4 được thực hiện theo cùng vertical slice, dù tài liệu tách heading để dễ review. Với mọi ngoại lệ V1-Cxx, server policy mới, capability UI mới và characterization/expected tests phải nằm trong cùng release gate; không deploy trạng thái trung gian mà UI cũ và server mới có contract khác nhau.

### Phase 5 — Enforcement và cleanup

- Xóa helper/check permission rời rạc không còn dùng.
- Thêm script CI phát hiện import `PERMISSIONS`/`hasPermission` và raw permission literal ngoài allowlist.
- Script lấy value từ permission registry, không chỉ tìm tên identifier; kiểm tra cả `permission.code` và các alias/re-export.
- Allowlist chỉ gồm permission-code registry, authorization kernel, notification policy data, seed/migration và test contract cần thiết; từng nhóm phải có lý do.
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
- Permission trùng lặp hoặc code lạ không đổi decision; code lạ bị bỏ qua và không gây allow.
- Thêm compatible scope grant không được làm scope hẹp đi; thêm permission không tương thích với action không được làm scope rộng ra.
- Permission scope rộng không thay thế action permission.
- Custom role có `UPDATE_DELIVERY` hoạt động như delivery queue đã chốt, không phụ thuộc `roleSlug`.
- Actor chỉ có `UPDATE_DELIVERY` mở được orders list, thấy assigned + unassigned và không mở được detail nếu thiếu `VIEW_DETAIL`.
- Scope `UNASSIGNED` của `UPDATE_DELIVERY` không rò sang payment approval, delete, tracking hoặc action không đăng ký grant này.
- Cùng permission set có thể cho scope khác nhau ở `order.list.view`, `order.detail.view` và `order.delivery.claim`.

### 10.3. Order và photo

- Delivery actor thấy assigned + unassigned trên list nhưng không mặc nhiên vào detail.
- Actor có `VIEW_DETAIL + UPDATE_DELIVERY` không mở detail order unassigned; chỉ detail order đã gán cho mình, trừ khi có global/creator scope hợp lệ.
- Claim chỉ nhận unassigned về actor; không claim order của driver khác.
- Query danh sách tài xế bị deny nếu thiếu `order.delivery.assignee_options.view`; actor có delivery scope hẹp không xem được dropdown assign người khác.
- Query vehicle option cho phép đúng hai nhánh `UPDATE_INFOR OR UPDATE_DELIVERY`, nhưng không tự cấp quyền quản trị vehicle catalog.
- Coordinator có action permission và global scope không bị scope yếu thu hẹp.
- Reopen đúng ba nhánh quyền đã chốt.
- `DELIVERING/DELIVERED` transition yêu cầu assigned driver.
- Photo delete: uploader hoặc `ORDER.DELETE`, cộng row scope và lock invariant.
- Upload photo giữ đúng permission, ownership và state matrix hiện tại.
- Patch delivery kết hợp address + vehicle + delivery person phải authorize đủ các sub-action trước write; thiếu một quyền thì không field nào được commit.
- Batch issue/finalize upload phải fail closed nếu có bất kỳ item nào không thuộc action/photo context hợp lệ.

### 10.4. Payment

- Legacy update thường yêu cầu creator + `PAYMENT.UPDATE`.
- Approval yêu cầu `PAYMENT.APPROVE`, không yêu cầu creator.
- Approval capability không yêu cầu thêm `PAYMENT.VIEW`; payment container vẫn hiển thị đúng nút khi đây là child capability duy nhất.
- `PAYMENT.UPDATE` không thay thế `PAYMENT.APPROVE` và ngược lại.
- Server classifier chọn action từ fresh `fromPayment + toPayment`; request không được tự truyền action.
- Mọi payment transition đích có capability riêng; `AWAIT_APPROVAL -> NOT_CONFIRMED` dùng approval capability.
- Retry QR bị ẩn ở UI và bị server deny khi thiếu capability.
- Retry QR kiểm tra payment intent thuộc order trong actor scope.
- Settings viewer nhận read-only; updater thực hiện mutation được.

### 10.5. User và role

- `profile.edit`, `role.assign`, `active_status.update` dùng `USER.UPDATE`.
- `password.reset` chỉ dùng `USER.RESET_PASSWORD`.
- Capability thay đổi theo actor/target.
- Actor chỉ có `USER.RESET_PASSWORD` reset được password qua control độc lập mà không chạy profile update.
- Không tự đổi role, tự vô hiệu hóa hoặc tự xóa khi invariant cấm.
- Không gỡ/vô hiệu hóa/xóa admin cuối cùng.
- Hai transaction đồng thời gỡ role/vô hiệu hóa hai admin cuối cùng không thể cùng commit; serialization conflict phải fail closed theo contract hiện tại.
- Không sửa/unassign/delete role slug `admin`.
- Không còn request tổng hợp commit profile trước rồi mới thất bại ở role/password authorization.

### 10.6. Dashboard và hiệu năng capability

- Dashboard page, aggregate metrics và recent orders dùng ba action riêng.
- V1 giữ đúng scope legacy của từng phần; test ghi nhận khác biệt thay vì tự hợp nhất.
- Capability batch cho 100 order/user không tăng query theo số action trên mỗi row.
- Pure policy không thực hiện database I/O.

### 10.7. Page/command parity

- Page guard chạy server-side.
- Có URL trực tiếp vẫn bị page action deny đúng.
- Gọi Server Action trực tiếp vẫn bị command action deny dù UI đã ẩn.
- Page view permission không tự trở thành command permission.
- Capability UI và command decision khớp tại cùng snapshot; command vẫn recheck fresh state.
- Direct URL vào tracking bị Server Component guard chặn; client bundle không import module `server-only`.

## 11. Acceptance criteria

V1 chỉ hoàn tất khi:

- Có typed catalog và registry exhaustive cho toàn bộ business action trong mục 6.
- Mapping permission nghiệp vụ được quản lý tập trung tại một registry `server-only` trong `src/lib/authorization/`.
- Không còn Client Component tự xây authorization rule từ permission code, trừ allowlist có lý do rõ.
- Mọi mutation nội bộ kiểm tra business action trên server.
- Mọi query nhạy cảm có action permission và scope rõ.
- Scope composition không phụ thuộc thứ tự permission và không để grant hẹp che grant rộng.
- Các call site không thuộc V1-C01…V1-C13 cho kết quả tương đương baseline.
- Các ngoại lệ V1-C01…V1-C13 có test chứng minh hành vi mới đúng quyết định đã chốt.
- `npm run typecheck`, authorization tests, unit tests liên quan, boundary lint và production build pass.
- Có danh sách import, alias, raw permission literal, `permission.code`, SQL/seed/migration references còn lại và lý do allowlist cho từng nhóm.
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
