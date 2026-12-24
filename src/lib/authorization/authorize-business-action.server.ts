import "server-only";
import { PERMISSIONS, type PermissionCode } from "@/permissions/registry";
import { BUSINESS_POLICY_REGISTRY, type PermissionRequirement, type PolicyKind } from "./business-policy-registry.server";
import {
  BUSINESS_ACTIONS as A,
  type BusinessAction,
  type BusinessActionContextMap,
  type OrderAuthorizationContext,
  type RoleAuthorizationContext,
  type UserAuthorizationContext
} from "./business-actions";
import type { AuthorizationDecision, AuthorizationReasonCode, ResolvedScope } from "./decision";
import { isOrderInResolvedScope, resolveOrderScope } from "./scopes/order-scope.server";
import { isValidProductionRecord, resolveProductionScope } from "./scopes/production-scope.server";
import type { ProductionActionContext } from "./business-actions";
import type { AuthorizationSubject } from "./subject";

// tạo list các permission được định nghĩa
const KNOWN_PERMISSIONS = new Set<PermissionCode>(Object.values(PERMISSIONS).flatMap((group) => Object.values(group)) as PermissionCode[]);

// lấy các permission được định nghĩa
const matched = (subject: AuthorizationSubject): PermissionCode[] => [...new Set(subject.permissions.filter((permission): permission is PermissionCode => KNOWN_PERMISSIONS.has(permission as PermissionCode)))];

// kiểm tra xem user có permission đó không
const has = (subject: AuthorizationSubject, permission: PermissionCode) => subject.permissions.includes(permission);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const isPositiveInteger = (value: unknown) => Number.isInteger(value) && Number(value) > 0;
const isNonNegativeInteger = (value: unknown) => Number.isInteger(value) && Number(value) >= 0;
const isNullablePositiveInteger = (value: unknown) => value === null || isPositiveInteger(value);
const isNullableString = (value: unknown) => value === null || typeof value === "string";

/** Runtime counterpart of BusinessActionContextMap. Never let omitted fields
 * silently disable an invariant, even when a caller bypasses TypeScript. */
function hasCompleteBusinessContext(
  action: BusinessAction,
  context: unknown,
  usesOrderScope: boolean,
): boolean {
  if (action === A.ORDER.LIST_VIEW) return context === undefined;
  if (!isRecord(context)) return !usesOrderScope && ![
    A.ORDER.PHOTO_DELETE,
    A.ORDER.STATUS_TRANSITION,
    A.ORDER.STATUS_REOPEN,
    A.USER.PROFILE_EDIT,
    A.USER.ROLE_ASSIGN,
    A.USER.PASSWORD_RESET,
    A.USER.ACTIVE_STATUS_UPDATE,
    A.USER.DELETE,
    A.ROLE.UPDATE,
    A.ROLE.USERS_UNASSIGN_ALL,
    A.ROLE.DELETE,
    A.NOTIFICATION.EVENT_RECEIVE,
  ].includes(action as never);

  if (usesOrderScope && (
    !isPositiveInteger(context.createdById) ||
    !isNullablePositiveInteger(context.deliveryPersonId)
  )) return false;

  if (action === A.ORDER.STATUS_TRANSITION || action === A.ORDER.STATUS_REOPEN) {
    return typeof context.orderStatus === "string" && typeof context.toStatus === "string";
  }
  if (action === A.ORDER.PHOTO_DELETE) {
    return typeof context.orderStatus === "string"
      && typeof context.paymentStatus === "string"
      && isNullablePositiveInteger(context.uploadedById)
      && typeof context.photoKind === "string"
      && isNonNegativeInteger(context.paymentEvidenceCount);
  }
  if (action === A.NOTIFICATION.EVENT_RECEIVE) {
    return Array.isArray(context.requiredPermissions);
  }

  if ([A.USER.PROFILE_EDIT, A.USER.PASSWORD_RESET].includes(action as never)) {
    return isPositiveInteger(context.targetUserId);
  }
  if (action === A.USER.ROLE_ASSIGN) {
    return isPositiveInteger(context.targetUserId)
      && isNullableString(context.targetRoleSlug)
      && typeof context.targetIsActive === "boolean"
      && isNullableString(context.nextRoleSlug)
      && isNonNegativeInteger(context.activeAdminCount);
  }
  if (action === A.USER.ACTIVE_STATUS_UPDATE) {
    return isPositiveInteger(context.targetUserId)
      && isNullableString(context.targetRoleSlug)
      && typeof context.targetIsActive === "boolean"
      && typeof context.nextIsActive === "boolean"
      && isNonNegativeInteger(context.activeAdminCount);
  }
  if (action === A.USER.DELETE) {
    return isPositiveInteger(context.targetUserId)
      && isNullableString(context.targetRoleSlug)
      && typeof context.targetIsActive === "boolean"
      && isNonNegativeInteger(context.activeAdminCount);
  }

  if (action === A.ROLE.UPDATE) {
    return typeof context.targetRoleSlug === "string" && typeof context.isActorsRole === "boolean";
  }
  if (action === A.ROLE.USERS_UNASSIGN_ALL) {
    return typeof context.targetRoleSlug === "string"
      && typeof context.isActorsRole === "boolean"
      && isNonNegativeInteger(context.assignedActiveUserCount);
  }
  if (action === A.ROLE.DELETE) {
    return typeof context.targetRoleSlug === "string"
      && typeof context.isActorsRole === "boolean"
      && isNonNegativeInteger(context.assignedUserCount);
  }

  return true;
}

// kiểm tra xem user có đủ điều kiện để thực hiện hành động không
function meets(subject: AuthorizationSubject, requirement: PermissionRequirement): boolean {
  // là activeActor hoặc contextual thì return true
  if (requirement.kind === "activeActor" || requirement.kind === "contextual")
    return true;

  // là allOf thì return true nếu tất cả các permission đều có
  if (requirement.kind === "allOf")
    return requirement.permissions.every((permission) => has(subject, permission));

  // là allOfAny thì return true nếu tất cả các required permission đều có và có ít nhất 1 trong any permission
  if (requirement.kind === "allOfAny")
    return requirement.required.every((permission) => has(subject, permission)) && requirement.any.some((permission) => has(subject, permission));

  // là any thì return true nếu có ít nhất 1 trong các permission
  return requirement.permissions.some((permission) => has(subject, permission));
}

// từ chối hành động
function deny<AKey extends BusinessAction>(
  action: AKey,
  reasonCode: AuthorizationReasonCode,
  permissions: readonly PermissionCode[],
  scope: ResolvedScope = { kind: "not_applicable" }
): AuthorizationDecision<AKey> {
  return { action, allowed: false, reasonCode, matchedPermissions: permissions, scope };
}

/**
 * kiểm tra các trường hợp đặc biệt của business action
 * @param action - Business action cần kiểm tra
 * @param subject - Subject thực hiện hành động
 * @param context - Context của hành động
 * @returns True nếu business action hợp lệ, false nếu không hợp lệ
 */
function contextualInvariant(
  action: BusinessAction,
  subject: AuthorizationSubject,
  context: unknown
): boolean {
  if (action === A.ORDER.DELIVERY_ADDRESS_UPDATE && !has(subject, PERMISSIONS.ORDER.UPDATE_INFOR)) {
    const order = context as OrderAuthorizationContext;
    return order.deliveryPersonId === subject.id &&
      order.orderStatus === "PREPARED" &&
      order.orderDelivery === "DELIVERY";
  }

  // kiểm tra action thông báo sự kiện (context có requiredPermissions là các permission cần có để nhận thông báo)
  if (action === A.NOTIFICATION.EVENT_RECEIVE) {
    const required = (context as { requiredPermissions?: readonly string[] } | undefined)?.requiredPermissions;
    return Array.isArray(required) && required.some((permission) => subject.permissions.includes(permission));
  }

  // kiểm tra action xóa ảnh trong đơn hàng (context có order là OrderAuthorizationContext)
  if (action === A.ORDER.PHOTO_DELETE) {
    const order = context as OrderAuthorizationContext;
    const ownsOrDeletes = order.uploadedById === subject.id || has(subject, PERMISSIONS.ORDER.DELETE) || has(subject, PERMISSIONS.ORDER.UPDATE_INFOR);
    if (!ownsOrDeletes) return false;
    if (order.photoKind === "WAREHOUSE_RECEIPT" && order.orderStatus !== "PULLING" && !has(subject, PERMISSIONS.ORDER.UPDATE_INFOR)) return false;
    if (order.photoKind !== "CONFIRM_RECEIPT_PAYMENT" && order.photoKind !== "WAREHOUSE_RECEIPT" && order.orderStatus === "DELIVERED" && !has(subject, PERMISSIONS.ORDER.UPDATE_INFOR)) return false;
    if (order.photoKind === "CONFIRM_RECEIPT_PAYMENT" && (order.paymentStatus === "AWAIT_APPROVAL" || order.paymentStatus === "PAID") && (order.paymentEvidenceCount ?? 0) <= 1) return false;
    return true;
  }

  // kiểm tra action mở lại đơn hàng (context có order là OrderAuthorizationContext)
  if (action === A.ORDER.STATUS_REOPEN) {
    const order = context as OrderAuthorizationContext;
    return order.orderStatus === "CANCELLED" && order.toStatus === "CREATED" && (
      has(subject, PERMISSIONS.ORDER.REOPEN) ||
      (has(subject, PERMISSIONS.ORDER.CREATE) && order.createdById === subject.id)
    );
  }

  // kiểm tra action chuyển trạng thái đơn hàng (context có order là OrderAuthorizationContext)
  if (action === A.ORDER.STATUS_TRANSITION) {
    const order = context as OrderAuthorizationContext;
    if (!order.toStatus) return false;
    if (order.toStatus === "CANCELLED") return has(subject, PERMISSIONS.ORDER.CANCEL);
    if (!has(subject, PERMISSIONS.ORDER.UPDATE_STATUS)) return false;
    const reachesDeliveryStage = order.toStatus === "DELIVERING" || order.toStatus === "DELIVERED";
    if (reachesDeliveryStage && order.deliveryPersonId !== subject.id) return false;
    const requiresDeliveryPermission = order.orderStatus === "PREPARED" || order.orderStatus === "DELIVERING";
    return requiresDeliveryPermission
      ? has(subject, PERMISSIONS.ORDER.UPDATE_DELIVERY)
      : has(subject, PERMISSIONS.ORDER.UPDATE_INFOR) || has(subject, PERMISSIONS.ORDER.UPDATE_DELIVERY);
  }

  return true;
}

/** Kiểm tra invariant cho các action tác động lên một user đích. */
function userTargetInvariant(action: BusinessAction, subject: AuthorizationSubject, context: unknown): boolean {
  const target = context as UserAuthorizationContext | undefined;
  if (!target || typeof target.targetUserId !== "number") return false;

  if ([A.USER.ROLE_ASSIGN, A.USER.ACTIVE_STATUS_UPDATE, A.USER.DELETE].includes(action as never) && target.targetUserId === subject.id)
    return false;

  if (action === A.USER.ROLE_ASSIGN && target.nextRoleSlug === "admin" && subject.roleSlug !== "admin")
    return false;

  const removesLastAdmin = target.targetRoleSlug === "admin" && target.targetIsActive === true && target.activeAdminCount !== undefined && target.activeAdminCount <= 1 && (
    action === A.USER.DELETE ||
    (action === A.USER.ACTIVE_STATUS_UPDATE && target.nextIsActive === false) ||
    (action === A.USER.ROLE_ASSIGN && target.nextRoleSlug !== "admin")
  );
  return !removesLastAdmin;
}

/** Kiểm tra invariant cho các action tác động lên một role đích. */
function roleTargetInvariant(action: BusinessAction, subject: AuthorizationSubject, context: unknown): boolean {
  const target = context as RoleAuthorizationContext | undefined;
  if (!target) return false;

  if (target.targetRoleSlug === "admin")
    return false;

  if ((action === A.ROLE.USERS_UNASSIGN_ALL || action === A.ROLE.DELETE) && target.isActorsRole)
    return false;

  if (action === A.ROLE.USERS_UNASSIGN_ALL && (target.assignedActiveUserCount ?? 0) > 0)
    return false;

  if (action === A.ROLE.DELETE && (target.assignedUserCount ?? 0) > 0)
    return false;

  return true;
}

/** Chỉ chạy target invariant khi policy trong registry yêu cầu. */
function targetInvariant(
  policy: PolicyKind | undefined,
  action: BusinessAction,
  subject: AuthorizationSubject,
  context: unknown
): boolean {
  if (policy === "userInvariant") return userTargetInvariant(action, subject, context);
  if (policy === "roleInvariant") return roleTargetInvariant(action, subject, context);
  return true;
}

/**
 * Kiểm tra xem subject có được thực hiện business action không
 * @param subject - Subject thực hiện hành động
 * @param action - Business action cần kiểm tra
 * @param context - Context của business action
 * @returns AuthorizationDecision
 */
export function authorizeBusinessAction<Action extends BusinessAction>(subject: AuthorizationSubject | null | undefined, action: Action, context: BusinessActionContextMap[Action]): AuthorizationDecision<Action> {
  // lấy danh sách quyền của subject
  const permissions = subject ? matched(subject) : [];

  // nếu không có subject hoặc subject.id là 0 thì return deny với reason là UNAUTHENTICATED
  if (!subject || subject.id === 0)
    return deny(action, "UNAUTHENTICATED", permissions);

  // nếu subject.isActive là false thì return deny với reason là INACTIVE
  if (!subject.isActive)
    return deny(action, "INACTIVE", permissions);

  // nếu không tìm thấy business action thì return deny với reason là POLICY_ERROR
  const definition = BUSINESS_POLICY_REGISTRY[action];
  if (!definition)
    return deny(action, "POLICY_ERROR", permissions);

  // nếu subject không có quyền thực hiện business action thì return deny với reason là MISSING_PERMISSION
  if (!meets(subject, definition.permission))
    return deny(action, "MISSING_PERMISSION", permissions);

  if (action.startsWith("production.")) {
    const productionContext = context as ProductionActionContext;
    if (!productionContext || typeof productionContext !== "object") return deny(action, "INCOMPLETE_CONTEXT", permissions);
    const isQueueAction = action === A.PRODUCTION.VIEW_QUEUE || action === A.PRODUCTION.DASHBOARD_VIEW;
    const isSupplierAction = action === A.PRODUCTION.VIEW_SUPPLIERS || action === A.PRODUCTION.CREATE_SUPPLIER;
    if ((isQueueAction && productionContext.kind !== "queue") || (isSupplierAction && productionContext.kind !== "supplier_catalog") || (!isQueueAction && !isSupplierAction && productionContext.kind !== "record"))
      return deny(action, "INCOMPLETE_CONTEXT", permissions);
    if (productionContext.kind === "record" && !isValidProductionRecord(productionContext.record)) return deny(action, "INCOMPLETE_CONTEXT", permissions);
    const scope = resolveProductionScope(subject, productionContext, action);
    if (scope.kind === "production" && !isSupplierAction && scope.grants.length === 0 && !scope.activeStages?.length) return deny(action, "OUT_OF_SCOPE", permissions, scope);
    return { action, allowed: true, matchedPermissions: permissions, scope };
  }

  if (!hasCompleteBusinessContext(
    action,
    context,
    Boolean(definition.compatibleScopeGrants?.length),
  )) return deny(action, "INCOMPLETE_CONTEXT", permissions);

  // nếu business action là contextual và không có context thì return deny với reason là INCOMPLETE_CONTEXT
  if (definition.permission.kind === "contextual" && !context)
    return deny(action, "INCOMPLETE_CONTEXT", permissions);

  // xác định scope của business action
  const scope = definition.compatibleScopeGrants ? resolveOrderScope(subject, definition.compatibleScopeGrants, action) : { kind: "not_applicable" } as const;

  // Kho tự xóa ảnh nhập kho do chính mình tải lên khi đơn đang Đang kéo, không cần order:view:entire.
  const photoContext = action === A.ORDER.PHOTO_DELETE && isRecord(context)
    ? (context as unknown as OrderAuthorizationContext)
    : null;
  const isOwnWarehouseReceiptDelete =
    photoContext !== null &&
    photoContext.photoKind === "WAREHOUSE_RECEIPT" &&
    photoContext.orderStatus === "PULLING" &&
    photoContext.uploadedById === subject.id &&
    subject.roleSlug === "warehouse" &&
    has(subject, PERMISSIONS.PRODUCTION.UPLOAD_RECEIPT);

  // nếu action là LIST_VIEW thì không xác định scope
  const resolvesCollectionScope = action === A.ORDER.LIST_VIEW;
  if (!isOwnWarehouseReceiptDelete && definition.compatibleScopeGrants?.length && !resolvesCollectionScope && (!context || !isOrderInResolvedScope(subject, context as OrderAuthorizationContext, scope)))
    return deny(action, context ? "OUT_OF_SCOPE" : "INCOMPLETE_CONTEXT", permissions, scope);

  // chỉ áp target invariant cho action được registry gắn policy tương ứng
  if (!contextualInvariant(action, subject, context) || !targetInvariant(definition.policy, action, subject, context))
    return deny(action, "INVARIANT_FAILED", permissions, scope);

  return { action, allowed: true, matchedPermissions: permissions, scope };
}

/**
 * Yêu cầu business action
 * @param subject - Subject thực hiện hành động
 * @param action - Business action cần kiểm tra
 * @param context - Context của business action
 * @returns AuthorizationDecision
 */
export function requireBusinessAction<Action extends BusinessAction>(subject: AuthorizationSubject | null | undefined, action: Action, context: BusinessActionContextMap[Action]): AuthorizationDecision<Action> {
  const decision = authorizeBusinessAction(subject, action, context);

  if (!decision.allowed) throw new Error("Bạn không có quyền thực hiện hành động này.");

  return decision;
}
