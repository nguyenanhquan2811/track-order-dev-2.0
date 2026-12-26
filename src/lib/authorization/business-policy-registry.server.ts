import "server-only";
import { PERMISSIONS, type PermissionCode } from "@/permissions/registry";
import type { BusinessAction, BusinessActionContextMap } from "./business-actions";
import { BUSINESS_ACTIONS as A } from "./business-actions";
import type { OrderScopeGrant } from "./decision";

/**
 * Single source of truth chuyển một `BusinessAction` thành yêu cầu permission,
 * order scope tương thích và loại invariant cần áp dụng.
 *
 * File là `server-only` vì nó diễn giải permission nội bộ thành quyền nghiệp vụ.
 * UI không được import registry này; Server Component phải resolve capability
 * thành boolean trước khi truyền xuống Client Component.
 */

/**
 * Biểu thức permission được kernel hỗ trợ.
 *
 * - `activeActor`: không đòi code cụ thể; bước kiểm tra subject vẫn bắt buộc.
 * - `allOf`: phải có toàn bộ code trong `permissions`.
 * - `anyOf`: chỉ cần ít nhất một code.
 * - `allOfAny`: phải có toàn bộ `required` và ít nhất một code trong `any`.
 * - `contextual`: requirement không thể quyết định chỉ từ permission; invariant
 *   trong evaluator sẽ dùng action + context để kết luận.
 */
export type PermissionRequirement =
  | { kind: "activeActor" }
  | { kind: "allOf"; permissions: readonly PermissionCode[] }
  | { kind: "anyOf"; permissions: readonly PermissionCode[] }
  | { kind: "allOfAny"; required: readonly PermissionCode[]; any: readonly PermissionCode[] }
  | { kind: "contextual" };

/**
 * Nhãn mô tả nhóm policy đặc biệt của một definition.
 * Evaluator dùng nhãn này để dispatch invariant thay vì suy luận từ tên action.
 */
export type PolicyKind = "standard" | "orderStatus" | "notificationEvent" | "userInvariant" | "roleInvariant" | "production";

/**
 * Policy đầy đủ của một business action.
 *
 * Generic `Action` và `Context` giữ quan hệ giữa key registry và context tương
 * ứng. `compatibleScopeGrants` chỉ khai báo những loại order scope được phép ảnh
 * hưởng action này; permission ngoài danh sách không thể vô tình mở rộng scope.
 */
export interface BusinessPolicyDefinition<Action extends BusinessAction, Context> {
  /** Action được mô tả; lặp lại key để dễ inspect và kiểm tra consistency. */
  readonly action: Action;
  /** Biểu thức permission cần vượt qua trước khi xét scope/invariant. */
  readonly permission: PermissionRequirement;
  /** Các grant order scope mà action cho phép; bỏ trống nếu không có row scope. */
  readonly compatibleScopeGrants?: readonly OrderScopeGrant[];
  /** Nhãn nhóm policy, mặc định là `standard`. */
  readonly policy?: PolicyKind;
  /**
   * Type witness chỉ dùng lúc compile để buộc definition mang đúng context.
   * Hàm không được gọi trong runtime authorization.
   */
  readonly _context: (context: Context) => Context;
}

/**
 * Mapped type exhaustive: mỗi `BusinessAction` phải có đúng một definition và
 * definition đó phải nhận `BusinessActionContextMap[K]` tương ứng.
 */
type BusinessPolicyRegistry = { [K in BusinessAction]: BusinessPolicyDefinition<K, BusinessActionContextMap[K]> };

/** Requirement dành cho action mà mọi actor hợp lệ/active đều được phép. */
const active = { kind: "activeActor" } as const;

/** Tạo requirement yêu cầu đồng thời tất cả permission truyền vào. */
const allOf = (...permissions: PermissionCode[]) => ({ kind: "allOf", permissions } as const);

/** Tạo requirement yêu cầu ít nhất một permission truyền vào. */
const anyOf = (...permissions: PermissionCode[]) => ({ kind: "anyOf", permissions } as const);

/** Tạo requirement kết hợp: đủ nhóm bắt buộc và có một quyền ở nhóm lựa chọn. */
const allOfAny = (required: readonly PermissionCode[], any: readonly PermissionCode[]) => ({ kind: "allOfAny", required, any } as const);

/** Đánh dấu action phải được quyết định bởi invariant có context. */
const contextual = { kind: "contextual" } as const;

/**
 * Factory cho action gắn với order scope.
 * `grants = []` được dùng cho action namespace order nhưng không cần lọc record,
 * ví dụ tạo order mới hoặc quyết định visibility của một field danh sách.
 */
const order = <K extends BusinessAction>(action: K, permission: PermissionRequirement, grants: readonly OrderScopeGrant[], policy: PolicyKind = "standard"): BusinessPolicyDefinition<K, BusinessActionContextMap[K]> => ({
  action,
  permission,
  compatibleScopeGrants: grants,
  policy,
  _context: (context) => context,
});

/** Factory cho action không cần resolve/check order row scope. */
const simple = <K extends BusinessAction>(
  action: K,
  permission: PermissionRequirement,
  policy: PolicyKind = "standard"
): BusinessPolicyDefinition<K, BusinessActionContextMap[K]> => ({
  action,
  permission,
  policy,
  _context: (context) => context,
});

/** Alias ngắn để bảng mapping tập trung vào quan hệ action → permission. */
const P = PERMISSIONS;

/** Các quan hệ order thông dụng cho action trên một record đã tồn tại. */
const ALL_RELATED = ["ALL", "CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR"] as const;

/**
 * Registry exhaustive của authorization V1.
 *
 * Mỗi entry trả lời ba câu hỏi độc lập:
 * 1. Actor cần permission nào cho loại hành động này?
 * 2. Nếu action tác động order, permission của actor tạo được scope nào trong
 *    tập `compatibleScopeGrants` của riêng action đó?
 * 3. Action có cần invariant theo trạng thái/target ngoài permission hay không?
 *
 * Ý nghĩa scope: `ALL` = mọi order, `CREATED_BY_ACTOR` = order actor tạo,
 * `ASSIGNED_TO_ACTOR` = order gán cho actor, `UNASSIGNED` = order chưa gán.
 * `satisfies BusinessPolicyRegistry` ở cuối giữ bảng đầy đủ khi thêm action mới.
 */
export const BUSINESS_POLICY_REGISTRY = {
  [A.HELP.PAGE_VIEW]: simple(A.HELP.PAGE_VIEW, active),
  // ---------- dashboard ----------
  [A.DASHBOARD.PAGE_VIEW]:
    simple(A.DASHBOARD.PAGE_VIEW, allOf(P.ORDER.VIEW)),

  [A.DASHBOARD.ORDER_METRICS_READ]:
    simple(A.DASHBOARD.ORDER_METRICS_READ, allOf(P.ORDER.VIEW)),


  // ---------- order ----------
  [A.ORDER.LIST_VIEW]:
    order(
      A.ORDER.LIST_VIEW,
      anyOf(P.ORDER.VIEW, P.ORDER.UPDATE_DELIVERY),
      ["ALL", "CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR", "UNASSIGNED"]
    ),

  [A.ORDER.DETAIL_VIEW]:
    order(
      A.ORDER.DETAIL_VIEW,
      allOf(P.ORDER.VIEW_DETAIL),
      ALL_RELATED
    ),

  [A.ORDER.DELIVERY_DETAIL_VIEW]:
    order(
      A.ORDER.DELIVERY_DETAIL_VIEW,
      allOf(P.ORDER.VIEW, P.ORDER.UPDATE_DELIVERY),
      ["ASSIGNED_TO_ACTOR", "UNASSIGNED"]
    ),

  [A.ORDER.CREATE_PAGE_VIEW]:
    simple(A.ORDER.CREATE_PAGE_VIEW, allOf(P.ORDER.CREATE)),

  [A.ORDER.DELIVERY_ASSIGNEE_OPTIONS_VIEW]:
    simple(
      A.ORDER.DELIVERY_ASSIGNEE_OPTIONS_VIEW,
      allOfAny([P.ORDER.UPDATE_DELIVERY], [P.ORDER.UPDATE_INFOR, P.ORDER.VIEW_ENTIRE])
    ),

  [A.VEHICLE.OPTIONS_VIEW]:
    simple(
      A.VEHICLE.OPTIONS_VIEW,
      anyOf(P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY)
    ),

  // ---------- Order command: permission thực thi + scope record ----------
  [A.ORDER.CREATE]:
    order(
      A.ORDER.CREATE,
      allOf(P.ORDER.CREATE),
      []
    ),
  [A.ORDER.BASIC_INFO_UPDATE]:
    order(
      A.ORDER.BASIC_INFO_UPDATE,
      allOf(P.ORDER.UPDATE_BASIC),
      ALL_RELATED
    ),
  [A.ORDER.DELIVERY_ADDRESS_UPDATE]:
    order(
      A.ORDER.DELIVERY_ADDRESS_UPDATE,
      anyOf(P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY),
      ["ALL", "ASSIGNED_TO_ACTOR"]
    ),
  [A.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE]:
    order(
      A.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE,
      allOf(P.ORDER.UPDATE_INFOR),
      ["ALL"]
    ),
  [A.ORDER.DELIVERY_VEHICLE_UPDATE]:
    order(
      A.ORDER.DELIVERY_VEHICLE_UPDATE,
      anyOf(P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY),
      ["ALL", "ASSIGNED_TO_ACTOR"]
    ),

  [A.ORDER.DELIVERY_CLAIM]:
    order(
      A.ORDER.DELIVERY_CLAIM,
      allOf(P.ORDER.UPDATE_DELIVERY),
      ["ALL", "UNASSIGNED"]
    ),

  [A.ORDER.DELIVERY_UNCLAIM]:
    order(
      A.ORDER.DELIVERY_UNCLAIM,
      allOf(P.ORDER.UPDATE_DELIVERY),
      ["ALL", "ASSIGNED_TO_ACTOR"]
    ),

  [A.ORDER.DELIVERY_ASSIGN]:
    order(
      A.ORDER.DELIVERY_ASSIGN,
      allOfAny([P.ORDER.UPDATE_DELIVERY], [P.ORDER.UPDATE_INFOR, P.ORDER.VIEW_ENTIRE]),
      ["ALL"]
    ),

  [A.ORDER.DELIVERY_REASSIGN]:
    order(
      A.ORDER.DELIVERY_REASSIGN,
      allOf(P.ORDER.UPDATE_DELIVERY),
      ["ALL", "ASSIGNED_TO_ACTOR"]
    ),

  [A.ORDER.STATUS_TRANSITION]:
    order(
      A.ORDER.STATUS_TRANSITION,
      contextual,
      ALL_RELATED,
      "orderStatus"
    ),

  [A.ORDER.STATUS_REOPEN]:
    order(
      A.ORDER.STATUS_REOPEN,
      contextual,
      ["ALL", "CREATED_BY_ACTOR"],
      "orderStatus"
    ),

  [A.ORDER.DELETE]:
    order(
      A.ORDER.DELETE,
      allOf(P.ORDER.DELETE),
      ALL_RELATED
    ),

  [A.ORDER.DELIVERY_PHOTO_UPLOAD]:
    order(
      A.ORDER.DELIVERY_PHOTO_UPLOAD,
      anyOf(P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY),
      ["ALL", "ASSIGNED_TO_ACTOR"]
    ),

  [A.ORDER.PAYMENT_PHOTO_UPLOAD]:
    order(
      A.ORDER.PAYMENT_PHOTO_UPLOAD,
      allOf(P.PAYMENT.UPDATE),
      ["ALL", "CREATED_BY_ACTOR"]
    ),

  [A.ORDER.PHOTO_DELETE]:
    order(
      A.ORDER.PHOTO_DELETE,
      contextual,
      ALL_RELATED
    ),

  // ---------- Navigation: chỉ quyết định link/filter nào xuất hiện ----------
  [A.NAVIGATION.ORDER_ACTION_NEEDED_VIEW]:
    simple(
      A.NAVIGATION.ORDER_ACTION_NEEDED_VIEW,
      allOf(P.ORDER.UPDATE_INFOR)
    ),

  [A.NAVIGATION.ORDER_INCOMPLETE_OWN_VIEW]:
    simple(
      A.NAVIGATION.ORDER_INCOMPLETE_OWN_VIEW,
      allOf(P.ORDER.UPDATE_STATUS)
    ),

  // ---------- Payment review page ----------
  [A.PAYMENT.REVIEW_QUEUE_VIEW]:
    simple(
      A.PAYMENT.REVIEW_QUEUE_VIEW,
      allOf(P.PAYMENT.TRANSACTION_VIEW)
    ),

  // ---------- audit ----------
  [A.AUDIT.ORDER_HISTORY_VIEW]:
    simple(A.AUDIT.ORDER_HISTORY_VIEW, allOf(P.AUDIT.ORDER_STATUS_HISTORY_VIEW)),

  // ---------- tracking ----------
  [A.TRACKING.MANAGE_PAGE_VIEW]:
    simple(A.TRACKING.MANAGE_PAGE_VIEW, allOf(P.ORDER.VIEW_DETAIL_PUBLIC)),

  [A.TRACKING.LINK_CREATE]:
    order(A.TRACKING.LINK_CREATE, allOf(P.ORDER.VIEW_DETAIL_PUBLIC), ALL_RELATED),

  [A.TRACKING.LINK_REVOKE]:
    order(A.TRACKING.LINK_REVOKE, allOf(P.ORDER.VIEW_DETAIL_PUBLIC), ALL_RELATED),


  // ---------- Notification settings page ----------
  [A.NOTIFICATION.PREFERENCES_VIEW]:
    simple(A.NOTIFICATION.PREFERENCES_VIEW, active),
  [A.NOTIFICATION.RULES_MANAGE]:
    simple(A.NOTIFICATION.RULES_MANAGE, allOf(P.ROLE.UPDATE)),

  // ---------- Calendar settings page ----------
  [A.CALENDAR.MANAGE_PAGE_VIEW]:
    simple(A.CALENDAR.MANAGE_PAGE_VIEW, allOf(P.SYSTEM_SETTING.VIEW_MANAGE)),

  // ---------- Storage settings page ----------
  [A.STORAGE.MANAGE_VIEW]:
    simple(A.STORAGE.MANAGE_VIEW, allOf(P.SYSTEM_SETTING.VIEW_MANAGE)),

  // ---------- Vehicle settings page ----------
  [A.VEHICLE.CATALOG_MANAGE_PAGE_VIEW]:
    simple(A.VEHICLE.CATALOG_MANAGE_PAGE_VIEW, allOf(P.ORDER.UPDATE_INFOR)),

  // ---------- Payment settings page ----------
  [A.PAYMENT.SETTINGS_VIEW]:
    simple(A.PAYMENT.SETTINGS_VIEW, allOf(P.PAYMENT.SETTINGS_VIEW)),

  // ---------- Field-level capability của order list; không phải row scope ----------
  [A.ORDER.FIELD_DELIVERY_INFO_VIEW]:
    order(A.ORDER.FIELD_DELIVERY_INFO_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.CREATE, P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY), []),
  [A.ORDER.FIELD_STATUS_VIEW]:
    order(A.ORDER.FIELD_STATUS_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW, P.ORDER.CREATE, P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_DELIVERY), []),
  [A.ORDER.FIELD_PAYMENT_STATUS_VIEW]:
    order(A.ORDER.FIELD_PAYMENT_STATUS_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.PAYMENT.VIEW, P.PAYMENT.UPDATE, P.PAYMENT.APPROVE, P.PAYMENT.TRANSACTION_VIEW), []),
  [A.ORDER.FIELD_CREATOR_VIEW]:
    order(A.ORDER.FIELD_CREATOR_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.UPDATE_INFOR), []),
  [A.ORDER.FIELD_DELIVERY_PERSON_VIEW]:
    order(A.ORDER.FIELD_DELIVERY_PERSON_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.CREATE, P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY), []),
  [A.ORDER.FIELD_CREATED_AT_VIEW]:
    order(A.ORDER.FIELD_CREATED_AT_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.CREATE, P.ORDER.UPDATE_INFOR), []),
  [A.ORDER.FIELD_DISPATCH_NOTE_VIEW]:
    order(A.ORDER.FIELD_DISPATCH_NOTE_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW, P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY), []),
  [A.ORDER.FIELD_SALES_NOTE_VIEW]:
    order(A.ORDER.FIELD_SALES_NOTE_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW, P.ORDER.CREATE, P.ORDER.UPDATE_BASIC, P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY), []),
  [A.ORDER.FIELD_PROCUREMENT_NOTE_VIEW]:
    order(A.ORDER.FIELD_PROCUREMENT_NOTE_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW, P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY), []),
  [A.ORDER.FIELD_SUPPLIER_VIEW]:
    order(A.ORDER.FIELD_SUPPLIER_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.PRODUCTION.VIEW), []),
  [A.ORDER.FIELD_CUT_ORDER_TEXT_VIEW]:
    order(A.ORDER.FIELD_CUT_ORDER_TEXT_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.CREATE, P.PRODUCTION.VIEW), []),
  [A.ORDER.FIELD_REQUESTED_SLA_TEXT_VIEW]:
    order(A.ORDER.FIELD_REQUESTED_SLA_TEXT_VIEW, anyOf(P.ORDER.VIEW_ENTIRE, P.ORDER.CREATE, P.PRODUCTION.VIEW), []),

  // ---------- Payment record action và payment data capability ----------
  [A.PAYMENT.OPERATIONS_VIEW]:
    order(A.PAYMENT.OPERATIONS_VIEW, anyOf(P.PAYMENT.VIEW, P.PAYMENT.TRANSACTION_VIEW), ALL_RELATED),
  [A.PAYMENT.TRANSACTION_VIEW]:
    simple(A.PAYMENT.TRANSACTION_VIEW, allOf(P.PAYMENT.TRANSACTION_VIEW)),
  [A.PAYMENT.TRANSACTION_RAW_VIEW]:
    simple(A.PAYMENT.TRANSACTION_RAW_VIEW, allOf(P.PAYMENT.TRANSACTION_RAW_VIEW)),
  [A.PAYMENT.EVIDENCE_VIEW]:
    simple(A.PAYMENT.EVIDENCE_VIEW, allOf(P.PAYMENT.VIEW_DETAIL)),
  [A.PAYMENT.STATUS_UPDATE]:
    order(A.PAYMENT.STATUS_UPDATE, allOf(P.PAYMENT.UPDATE), ["CREATED_BY_ACTOR"]),
  [A.PAYMENT.APPROVAL_DECIDE]:
    order(A.PAYMENT.APPROVAL_DECIDE, allOf(P.PAYMENT.APPROVE), ALL_RELATED),
  [A.PAYMENT.REVIEW_CASE_LINK]:
    order(A.PAYMENT.REVIEW_CASE_LINK, allOf(P.PAYMENT.APPROVE), ALL_RELATED),
  [A.PAYMENT.TRANSACTION_RECONCILE]:
    order(A.PAYMENT.TRANSACTION_RECONCILE, allOf(P.PAYMENT.RECONCILE), ALL_RELATED),
  [A.PAYMENT.PROVIDER_REQUEST_RETRY]:
    order(A.PAYMENT.PROVIDER_REQUEST_RETRY, allOf(P.PAYMENT.UPDATE), ALL_RELATED),
  [A.PAYMENT.SETTINGS_UPDATE]:
    simple(A.PAYMENT.SETTINGS_UPDATE, allOf(P.PAYMENT.SETTINGS_UPDATE)),

  // ---------- User management; target invariant được evaluator áp dụng ----------
  [A.USER.LIST_VIEW]:
    simple(A.USER.LIST_VIEW, allOf(P.USER.VIEW_LIST)),
  [A.USER.CREATE]:
    simple(A.USER.CREATE, allOf(P.USER.UPDATE)),
  [A.USER.PROFILE_EDIT]:
    simple(A.USER.PROFILE_EDIT, allOf(P.USER.UPDATE), "userInvariant"),
  [A.USER.ROLE_ASSIGN]:
    simple(A.USER.ROLE_ASSIGN, allOf(P.USER.UPDATE), "userInvariant"),
  [A.USER.PASSWORD_RESET]:
    simple(A.USER.PASSWORD_RESET, allOf(P.USER.RESET_PASSWORD), "userInvariant"),
  [A.USER.ACTIVE_STATUS_UPDATE]:
    simple(A.USER.ACTIVE_STATUS_UPDATE, allOf(P.USER.UPDATE), "userInvariant"),
  [A.USER.DELETE]:
    simple(A.USER.DELETE, allOf(P.USER.DELETE), "userInvariant"),

  // ---------- Role management; role admin và role đang dùng được bảo vệ ----------
  [A.ROLE.LIST_VIEW]:
    simple(A.ROLE.LIST_VIEW, allOf(P.ROLE.VIEW_LIST)),
  [A.ROLE.CREATE]:
    simple(A.ROLE.CREATE, allOf(P.ROLE.CREATE)),
  [A.ROLE.UPDATE]:
    simple(A.ROLE.UPDATE, allOf(P.ROLE.UPDATE), "roleInvariant"),
  [A.ROLE.USERS_UNASSIGN_ALL]:
    simple(A.ROLE.USERS_UNASSIGN_ALL, allOf(P.ROLE.DELETE), "roleInvariant"),
  [A.ROLE.DELETE]:
    simple(A.ROLE.DELETE, allOf(P.ROLE.DELETE), "roleInvariant"),

  // ---------- Notification inbox/preference/rule/recipient ----------
  [A.NOTIFICATION.INBOX_VIEW]:
    simple(A.NOTIFICATION.INBOX_VIEW, active),
  [A.NOTIFICATION.INBOX_MARK_READ]:
    simple(A.NOTIFICATION.INBOX_MARK_READ, active),
  [A.NOTIFICATION.PREFERENCES_UPDATE]:
    simple(A.NOTIFICATION.PREFERENCES_UPDATE, active),
  [A.NOTIFICATION.RULES_UPDATE]:
    simple(A.NOTIFICATION.RULES_UPDATE, allOf(P.ROLE.UPDATE)),
  [A.NOTIFICATION.EVENT_RECEIVE]:
    simple(A.NOTIFICATION.EVENT_RECEIVE, contextual, "notificationEvent"),

  // ---------- Calendar command ----------
  [A.CALENDAR.SCHEDULE_UPDATE]:
    simple(A.CALENDAR.SCHEDULE_UPDATE, allOf(P.SYSTEM_SETTING.VIEW_MANAGE)),
  [A.CALENDAR.HOLIDAY_CREATE]:
    simple(A.CALENDAR.HOLIDAY_CREATE, allOf(P.SYSTEM_SETTING.VIEW_MANAGE)),
  [A.CALENDAR.HOLIDAY_DELETE]:
    simple(A.CALENDAR.HOLIDAY_DELETE, allOf(P.SYSTEM_SETTING.VIEW_MANAGE)),

  // ---------- Vehicle command ----------
  [A.VEHICLE.CREATE]:
    simple(A.VEHICLE.CREATE, allOf(P.ORDER.UPDATE_INFOR)),
  [A.VEHICLE.UPDATE]:
    simple(A.VEHICLE.UPDATE, allOf(P.ORDER.UPDATE_INFOR)),
  [A.VEHICLE.ACTIVE_STATUS_UPDATE]:
    simple(A.VEHICLE.ACTIVE_STATUS_UPDATE, allOf(P.ORDER.UPDATE_INFOR)),

  // ---------- Storage query ----------
  [A.STORAGE.DASHBOARD_VIEW]:
    simple(A.STORAGE.DASHBOARD_VIEW, allOf(P.SYSTEM_SETTING.VIEW_MANAGE)),
  [A.STORAGE.CLEANUP_RUN_VIEW]:
    simple(A.STORAGE.CLEANUP_RUN_VIEW, allOf(P.SYSTEM_SETTING.VIEW_MANAGE)),

  [A.PRODUCTION.VIEW_QUEUE]: simple(A.PRODUCTION.VIEW_QUEUE, allOf(P.PRODUCTION.VIEW), "production"),
  [A.PRODUCTION.DASHBOARD_VIEW]: simple(A.PRODUCTION.DASHBOARD_VIEW, allOf(P.PRODUCTION.VIEW, P.PRODUCTION.DASHBOARD_VIEW), "production"),
  [A.PRODUCTION.VIEW_DETAIL]: simple(A.PRODUCTION.VIEW_DETAIL, allOf(P.PRODUCTION.VIEW), "production"),
  [A.PRODUCTION.MARK_NO_STOCK]: simple(A.PRODUCTION.MARK_NO_STOCK, allOf(P.PRODUCTION.MARK_NO_STOCK), "production"),
  [A.PRODUCTION.CREATE_CUT_ORDER]: simple(A.PRODUCTION.CREATE_CUT_ORDER, allOf(P.PRODUCTION.CREATE_CUT_ORDER), "production"),
  [A.PRODUCTION.SWITCH_TRACK]: simple(A.PRODUCTION.SWITCH_TRACK, allOf(P.PRODUCTION.CREATE_CUT_ORDER), "production"),
  [A.PRODUCTION.START_CUTTING]: simple(A.PRODUCTION.START_CUTTING, allOf(P.PRODUCTION.START_CUTTING), "production"),
  [A.PRODUCTION.FINISH_CUTTING]: simple(A.PRODUCTION.FINISH_CUTTING, allOf(P.PRODUCTION.FINISH_CUTTING), "production"),
  [A.PRODUCTION.VIEW_SUPPLIERS]: simple(A.PRODUCTION.VIEW_SUPPLIERS, allOf(P.PRODUCTION.VIEW_SUPPLIERS), "production"),
  [A.PRODUCTION.CREATE_SUPPLIER]: simple(A.PRODUCTION.CREATE_SUPPLIER, allOf(P.PRODUCTION.CREATE_SUPPLIER), "production"),
  [A.PRODUCTION.START_PULLING]: simple(A.PRODUCTION.START_PULLING, allOf(P.PRODUCTION.START_PULLING), "production"),
  [A.PRODUCTION.UPLOAD_RECEIPT]: simple(A.PRODUCTION.UPLOAD_RECEIPT, allOf(P.PRODUCTION.UPLOAD_RECEIPT), "production"),
  [A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT]: simple(A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, allOf(P.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT), "production"),

  // ---------- Complaints ----------
  [A.COMPLAINT.LIST_VIEW]:
    simple(A.COMPLAINT.LIST_VIEW, allOf(P.COMPLAINT.VIEW)),
  [A.COMPLAINT.VIEW_DETAIL]:
    order(
      A.COMPLAINT.VIEW_DETAIL,
      allOf(P.COMPLAINT.VIEW),
      ["ALL", "CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR", "UNASSIGNED"]
    ),
  [A.COMPLAINT.CREATE]:
    order(
      A.COMPLAINT.CREATE,
      allOf(P.COMPLAINT.CREATE),
      ["ALL", "CREATED_BY_ACTOR"]
    ),
  [A.COMPLAINT.UPDATE]:
    order(
      A.COMPLAINT.UPDATE,
      allOf(P.COMPLAINT.UPDATE),
      ["ALL", "CREATED_BY_ACTOR"]
    ),
  [A.COMPLAINT.REVIEW]:
    simple(A.COMPLAINT.REVIEW, allOf(P.COMPLAINT.REVIEW)),
  [A.COMPLAINT.CLOSE]:
    order(
      A.COMPLAINT.CLOSE,
      allOf(P.COMPLAINT.CLOSE),
      ["ALL", "CREATED_BY_ACTOR"]
    ),
  [A.COMPLAINT.CANCEL]:
    order(
      A.COMPLAINT.CANCEL,
      allOf(P.COMPLAINT.CANCEL),
      ["ALL", "CREATED_BY_ACTOR"]
    ),
} satisfies BusinessPolicyRegistry;
