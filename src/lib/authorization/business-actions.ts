/**
 * Vocabulary nghiệp vụ dùng chung của authorization V1.
 *
 * File này cố ý không import `server-only`, permission registry hoặc database để
 * Server Component, schema và type của adapter có thể dùng tên action mà không
 * kéo policy triển khai vào client bundle. Đây chỉ là danh mục "hệ thống đang
 * xin phép làm gì"; mapping "action cần permission nào" nằm ở
 * `business-policy-registry.server.ts`.
 */

/**
 * Đi đệ quy qua object lồng nhau và lấy union của toàn bộ giá trị lá.
 * Với `typeof BUSINESS_ACTIONS`, kết quả là union các chuỗi literal như
 * `"order.list.view" | "user.role.assign" | ...`, thay vì kiểu `string` rộng.
 */
type DeepValue<T> = T extends object ? DeepValue<T[keyof T]> : T;

/**
 * Danh mục đầy đủ các quyết định phân quyền ở cấp nghiệp vụ.
 *
 * Tên action mô tả intent của ứng dụng, không đồng nhất với permission code lưu
 * trong DB. Một action có thể cần một permission, nhiều permission, chỉ cần actor
 * active, hoặc cần policy dựa trên context. Khi thêm action mới phải đồng thời
 * thêm mapping vào `BUSINESS_POLICY_REGISTRY`; type `satisfies` ở registry sẽ báo
 * lỗi compile nếu bỏ sót.
 */
export const BUSINESS_ACTIONS = {
  HELP: {
    PAGE_VIEW: "help.page.view",
  },
  DASHBOARD: {
    PAGE_VIEW: "dashboard.page.view",
    ORDER_METRICS_READ: "dashboard.order_metrics.read",
  },

  ORDER: {
    LIST_VIEW: "order.list.view",
    DETAIL_VIEW: "order.detail.view",
    DELIVERY_DETAIL_VIEW: "order.delivery.detail.view",
    CREATE_PAGE_VIEW: "order.create.page.view",
    CREATE: "order.create",
    DELIVERY_ASSIGNEE_OPTIONS_VIEW: "order.delivery.assignee_options.view",
    BASIC_INFO_UPDATE: "order.basic_info.update",
    DELIVERY_ADDRESS_UPDATE: "order.delivery.address.update",
    DELIVERY_DISPATCH_NOTE_UPDATE: "order.delivery.dispatch_note.update",
    DELIVERY_VEHICLE_UPDATE: "order.delivery.vehicle.update",
    DELIVERY_CLAIM: "order.delivery.claim",
    DELIVERY_UNCLAIM: "order.delivery.unclaim",
    DELIVERY_ASSIGN: "order.delivery.assign",
    DELIVERY_REASSIGN: "order.delivery.reassign",
    STATUS_TRANSITION: "order.status.transition",
    STATUS_REOPEN: "order.status.reopen",
    DELETE: "order.delete",
    DELIVERY_PHOTO_UPLOAD: "order.delivery_photo.upload",
    PAYMENT_PHOTO_UPLOAD: "order.payment_photo.upload",
    PHOTO_DELETE: "order.photo.delete",
    FIELD_DELIVERY_INFO_VIEW: "order.list.field.delivery_info.view",
    FIELD_STATUS_VIEW: "order.list.field.status.view",
    FIELD_PAYMENT_STATUS_VIEW: "order.list.field.payment_status.view",
    FIELD_CREATOR_VIEW: "order.list.field.creator.view",
    FIELD_DELIVERY_PERSON_VIEW: "order.list.field.delivery_person.view",
    FIELD_CREATED_AT_VIEW: "order.list.field.created_at.view",
    FIELD_DISPATCH_NOTE_VIEW: "order.list.field.dispatch_note.view",
    FIELD_SALES_NOTE_VIEW: "order.list.field.sales_note.view",
    FIELD_PROCUREMENT_NOTE_VIEW: "order.list.field.procurement_note.view",
    FIELD_SUPPLIER_VIEW: "order.list.field.supplier.view",
    FIELD_CUT_ORDER_TEXT_VIEW: "order.list.field.cut_order_text.view",
    FIELD_REQUESTED_SLA_TEXT_VIEW: "order.list.field.requested_sla_text.view",
  },

  VEHICLE: {
    OPTIONS_VIEW: "vehicle.options.view",
    CATALOG_MANAGE_PAGE_VIEW: "vehicle_catalog.manage.page.view",
    CREATE: "vehicle.create",
    UPDATE: "vehicle.update",
    ACTIVE_STATUS_UPDATE: "vehicle.active_status.update"
  },

  NAVIGATION: {
    ORDER_ACTION_NEEDED_VIEW: "navigation.order.action_needed.view",
    ORDER_INCOMPLETE_OWN_VIEW: "navigation.order.incomplete_own.view"
  },

  PAYMENT: {
    REVIEW_QUEUE_VIEW: "payment.review_queue.view",
    OPERATIONS_VIEW: "payment.operations.view",
    TRANSACTION_VIEW: "payment.transaction.view",
    TRANSACTION_RAW_VIEW: "payment.transaction.raw.view",
    EVIDENCE_VIEW: "payment.evidence.view",
    STATUS_UPDATE: "payment.status.update",
    APPROVAL_DECIDE: "payment.approval.decide",
    REVIEW_CASE_LINK: "payment.review_case.link",
    TRANSACTION_RECONCILE: "payment.transaction.reconcile",
    PROVIDER_REQUEST_RETRY: "payment.provider_request.retry",
    SETTINGS_VIEW: "payment.settings.view",
    SETTINGS_UPDATE: "payment.settings.update",
  },

  TRACKING: {
    MANAGE_PAGE_VIEW: "tracking.manage.page.view",
    LINK_CREATE: "tracking.link.create",
    LINK_REVOKE: "tracking.link.revoke"
  },

  USER: {
    LIST_VIEW: "user.list.view",
    CREATE: "user.create",
    PROFILE_EDIT: "user.profile.edit",
    ROLE_ASSIGN: "user.role.assign",
    PASSWORD_RESET: "user.password.reset",
    ACTIVE_STATUS_UPDATE: "user.active_status.update",
    DELETE: "user.delete"
  },

  ROLE: {
    LIST_VIEW: "role.list.view",
    CREATE: "role.create",
    UPDATE: "role.update",
    USERS_UNASSIGN_ALL: "role.users.unassign_all",
    DELETE: "role.delete"
  },

  NOTIFICATION: {
    PREFERENCES_VIEW: "notification.preferences.view",
    RULES_MANAGE: "notification.rules.manage",
    INBOX_VIEW: "notification.inbox.view",
    INBOX_MARK_READ: "notification.inbox.mark_read",
    PREFERENCES_UPDATE: "notification.preferences.update",
    RULES_UPDATE: "notification.rules.update",
    EVENT_RECEIVE: "notification.event.receive"
  },

  CALENDAR: {
    MANAGE_PAGE_VIEW: "calendar.manage.page.view",
    SCHEDULE_UPDATE: "calendar.schedule.update",
    HOLIDAY_CREATE: "calendar.holiday.create",
    HOLIDAY_DELETE: "calendar.holiday.delete"
  },

  STORAGE: {
    MANAGE_VIEW: "storage.manage.view",
    DASHBOARD_VIEW: "storage.dashboard.view",
    CLEANUP_RUN_VIEW: "storage.cleanup_run.view"
  },

  AUDIT: {
    ORDER_HISTORY_VIEW: "audit.order_history.view"
  },
  PRODUCTION: {
    VIEW_QUEUE: "production.queue.view",
    DASHBOARD_VIEW: "production.dashboard.view",
    VIEW_DETAIL: "production.detail.view",
    MARK_NO_STOCK: "production.mark_no_stock",
    CREATE_CUT_ORDER: "production.create_cut_order",
    SWITCH_TRACK: "production.track.switch",
    START_CUTTING: "production.cutting.start",
    FINISH_CUTTING: "production.cutting.finish",
    VIEW_SUPPLIERS: "production.suppliers.view",
    CREATE_SUPPLIER: "production.suppliers.create",
    START_PULLING: "production.pulling.start",
    UPLOAD_RECEIPT: "production.receipt.upload",
    CONFIRM_WAREHOUSE_RECEIPT: "production.receipt.confirm",
  },
  COMPLAINT: {
    LIST_VIEW: "complaint.list.view",
    VIEW_DETAIL: "complaint.detail.view",
    CREATE: "complaint.create",
    UPDATE: "complaint.update",
    REVIEW: "complaint.review",
    CLOSE: "complaint.close",
    CANCEL: "complaint.cancel",
  },
} as const;

/** Union tất cả chuỗi action hợp lệ được suy ra từ `BUSINESS_ACTIONS`. */
export type BusinessAction = DeepValue<typeof BUSINESS_ACTIONS>;

/**
 * Snapshot tối thiểu của một order cần cho policy record-level.
 *
 * `createdById` và `deliveryPersonId` luôn bắt buộc vì scope order dựa trên hai
 * quan hệ này. Các trường optional chỉ phải được truyền khi action tương ứng cần
 * invariant đó, ví dụ transition, xóa ảnh hoặc đổi người giao. Kernel không tự
 * query DB; page/query/command phải load context mới nhất trước khi authorize.
 */
export interface OrderAuthorizationContext {
  /** User tạo order; dùng cho scope `CREATED_BY_ACTOR`. */
  createdById: number;
  /** User đang được giao order; `null` nghĩa là order chưa phân công. */
  deliveryPersonId: number | null;
  /** Trạng thái order hiện tại, cần cho transition và quy tắc khóa ảnh. */
  orderStatus?: string;
  /** Hình thức giao hàng, cần khi người giao bổ sung địa chỉ. */
  orderDelivery?: string;
  /** Trạng thái thanh toán hiện tại, cần cho quy tắc ảnh chứng từ. */
  paymentStatus?: string;
  /** User đã upload ảnh đang xét; dùng cho ownership khi xóa ảnh. */
  uploadedById?: number | null;
  /** Loại ảnh đang xét, ví dụ `CONFIRM_RECEIPT_PAYMENT`. */
  photoKind?: string;
  /** Người giao dự kiến sau mutation; dành cho policy gán/chuyển người giao. */
  targetDeliveryPersonId?: number | null;
  /** Trạng thái order đích do server phân loại từ intent hợp lệ. */
  toStatus?: string;
  /** Số ảnh chứng từ còn lại trước khi xóa, dùng để bảo vệ ảnh cuối cùng. */
  paymentEvidenceCount?: number;
}

export interface OrderStatusAuthorizationContext extends OrderAuthorizationContext {
  orderStatus: string;
  toStatus: string;
}

export interface OrderPhotoDeleteAuthorizationContext extends OrderAuthorizationContext {
  orderStatus: string;
  paymentStatus: string;
  uploadedById: number | null;
  photoKind: string;
  paymentEvidenceCount: number;
}

/**
 * Context cho các thao tác lên một user đích.
 * Các giá trị before/after và số admin active phải được lấy từ DB; chúng giúp
 * policy chặn self-mutation, nâng quyền admin trái phép và mất admin cuối cùng.
 */
export interface UserAuthorizationContext {
  /** ID user bị tác động, không phải ID actor đang thao tác. */
  targetUserId: number;
  /** Slug role hiện tại của user đích. */
  targetRoleSlug?: string | null;
  /** Trạng thái active hiện tại của user đích. */
  targetIsActive?: boolean;
  /** Slug role sẽ được gán; `null` nghĩa là gỡ role. */
  nextRoleSlug?: string | null;
  /** Trạng thái active sau mutation. */
  nextIsActive?: boolean;
  /** Tổng số admin active tại thời điểm kiểm tra. */
  activeAdminCount?: number;
}

export interface UserRoleAssignAuthorizationContext extends UserAuthorizationContext {
  targetRoleSlug: string | null;
  targetIsActive: boolean;
  nextRoleSlug: string | null;
  activeAdminCount: number;
}

export interface UserActiveStatusAuthorizationContext extends UserAuthorizationContext {
  targetRoleSlug: string | null;
  targetIsActive: boolean;
  nextIsActive: boolean;
  activeAdminCount: number;
}

export interface UserDeleteAuthorizationContext extends UserAuthorizationContext {
  targetRoleSlug: string | null;
  targetIsActive: boolean;
  activeAdminCount: number;
}

/** Context cho mutation tác động lên một role cụ thể. */
export interface RoleAuthorizationContext {
  /** Slug role đích; role `admin` là bất biến trong V1. */
  targetRoleSlug: string;
  /** Actor hiện có đang dùng chính role đích hay không. */
  isActorsRole?: boolean;
  /** Số user đang gắn với role, dùng để chặn xóa role còn được sử dụng. */
  assignedUserCount?: number;
  /** Số user active đang dùng role; bulk unassign phải từ chối khi > 0. */
  assignedActiveUserCount?: number;
}

export interface RoleUpdateAuthorizationContext extends RoleAuthorizationContext {
  isActorsRole: boolean;
}

export interface RoleUnassignAuthorizationContext extends RoleAuthorizationContext {
  isActorsRole: boolean;
  assignedActiveUserCount: number;
}

export interface RoleDeleteAuthorizationContext extends RoleAuthorizationContext {
  isActorsRole: boolean;
  assignedUserCount: number;
}

/**
 * Context cho quyết định một actor có được nhận loại notification hay không.
 * Danh sách dùng semantics OR: có ít nhất một permission là đủ.
 */
export interface NotificationEventContext {
  requiredPermissions: readonly string[];
}

export type ProductionTrack = "CUTTING" | "PULLING";
export type ProductionStage =
  | "AWAITING_CUT_ORDER"
  | "CUT_ORDER_CREATED"
  | "CUTTING"
  | "PULLING"
  | "STOCK_READY";
export type ProductionOrderStatus =
  | "CREATED"
  | "NO_STOCK"
  | "CUT_ORDER_CREATED"
  | "CUTTING"
  | "PULLING"
  | "STOCK_READY"
  | "PREPARING"
  | "PREPARED"
  | "CANCELLED"
  | "DELIVERING"
  | "DELIVERED";
export interface ProductionCaseContext { id: string; orderId: number; cycle: number; stage: ProductionStage; nextTrack: ProductionTrack | null; closedAt: null; }
export interface ProductionRecordContext { orderId: number; createdById: number; deliveryPersonId: number | null; orderStatus: ProductionOrderStatus; activeCase: ProductionCaseContext | null; }
export type ProductionActionContext = { kind: "queue" } | { kind: "supplier_catalog" } | { kind: "record"; record: ProductionRecordContext };

/**
 * Nhóm action cần `OrderAuthorizationContext` vì quyết định phụ thuộc một order
 * cụ thể. Bao gồm cả payment/tracking record action có owner là order.
 */
type OrderAction =
  | `order.${string}`
  | `complaint.${"detail.view" | "create" | "update" | "close" | "cancel"}`
  | `payment.${"operations.view"
  | "status.update"
  | "approval.decide"
  | "review_case.link"
  | "transaction.reconcile"
  | "provider_request.retry"}`
  | `tracking.link.${"create"
  | "revoke"}`;

/** Nhóm action cần biết user đích và các invariant liên quan đến user đó. */
type UserAction =
  | `user.${"profile.edit"
  | "role.assign"
  | "password.reset"
  | "active_status.update"
  | "delete"}`;

/** Nhóm action cần biết role đích; create/list không cần record context. */
type RoleTargetAction =
  | `role.${"update"
  | "users.unassign_all"
  | "delete"}`;

/**
 * Ngoại lệ trong namespace `order.*` nhưng không authorize trên một order đã tồn
 * tại. Các action này nhận `undefined` thay vì `OrderAuthorizationContext`.
 */
type NonRecordOrderAction =
  | "order.list.view"
  | "order.create.page.view"
  | "order.delivery.assignee_options.view"
  | "order.create"
  | `order.list.field.${string}`;

/**
 * Bảng ánh xạ type-level từ action sang đúng loại context mà caller phải truyền.
 *
 * Conditional mapped type này làm các lời gọi như
 * `authorizeBusinessAction(actor, A.ORDER.DELETE, undefined)` lỗi compile, đồng
 * thời không bắt page-level action phải dựng context giả. Đây chỉ bảo đảm shape ở
 * compile time; evaluator vẫn fail closed khi runtime thiếu context bắt buộc.
 */
export type BusinessActionContextMap = {
  [A in BusinessAction]: A extends NonRecordOrderAction ? undefined
  : A extends `production.${string}` ? ProductionActionContext
  : A extends "order.photo.delete" ? OrderPhotoDeleteAuthorizationContext
  : A extends `order.status.${"transition" | "reopen"}` ? OrderStatusAuthorizationContext
  : A extends "user.role.assign" ? UserRoleAssignAuthorizationContext
  : A extends "user.active_status.update" ? UserActiveStatusAuthorizationContext
  : A extends "user.delete" ? UserDeleteAuthorizationContext
  : A extends "role.update" ? RoleUpdateAuthorizationContext
  : A extends "role.users.unassign_all" ? RoleUnassignAuthorizationContext
  : A extends "role.delete" ? RoleDeleteAuthorizationContext
  : A extends OrderAction ? OrderAuthorizationContext
  : A extends UserAction ? UserAuthorizationContext
  : A extends RoleTargetAction ? RoleAuthorizationContext
  : A extends "notification.event.receive" ? NotificationEventContext
  : undefined;
};
