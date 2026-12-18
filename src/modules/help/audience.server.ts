import "server-only";
import type { Actor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A, type BusinessAction, type BusinessActionContextMap } from "@/lib/authorization/business-actions";

/** Documentation eligibility only, never a grant to execute an action.
 * Representative contexts ask whether a supported use case can apply to this
 * actor. They are not real orders/users. Actual pages and commands still check
 * the real record, state machine and evidence. No permission mapping is copied.
 */
export function getHelpAudience(actor: Actor) {
  const valid = actor.id > 0 && actor.isActive && actor.roleId !== null && actor.roleSlug !== null;
  const can = <K extends BusinessAction>(action: K, context: BusinessActionContextMap[K]) =>
    valid && authorizeBusinessAction(actor, action, context).allowed;
  const own = { createdById: actor.id, deliveryPersonId: actor.id };
  const targetUser = { targetUserId: actor.id + 1, targetRoleSlug: "help-example", targetIsActive: false, nextIsActive: true, nextRoleSlug: "help-example", activeAdminCount: 2 };
  const targetRole = { targetRoleSlug: "help-example", isActorsRole: false, assignedUserCount: 0, assignedActiveUserCount: 0 };
  const list = can(A.ORDER.LIST_VIEW, undefined);
  const detail = can(A.ORDER.DETAIL_VIEW, own);
  const operations = detail && [A.PAYMENT.OPERATIONS_VIEW, A.PAYMENT.APPROVAL_DECIDE, A.PAYMENT.PROVIDER_REQUEST_RETRY].some((action) => can(action, own));
  const users = can(A.USER.LIST_VIEW, undefined);
  const roles = can(A.ROLE.LIST_VIEW, undefined);
  return {
    common: can(A.HELP.PAGE_VIEW, undefined),
    orders: list,
    detail,
    paymentStatus: can(A.ORDER.FIELD_PAYMENT_STATUS_VIEW, undefined),
    create: can(A.ORDER.CREATE_PAGE_VIEW, undefined),
    createPaymentProof: can(A.ORDER.CREATE_PAGE_VIEW, undefined) && can(A.ORDER.PAYMENT_PHOTO_UPLOAD, own),
    basic: detail && can(A.ORDER.BASIC_INFO_UPDATE, own),
    dispatch: detail && can(A.ORDER.DELIVERY_ADDRESS_UPDATE, own),
    vehicle: detail && can(A.ORDER.DELIVERY_VEHICLE_UPDATE, own),
    assign: detail && can(A.ORDER.DELIVERY_ASSIGN, own),
    claim: list && can(A.ORDER.DELIVERY_CLAIM, { ...own, deliveryPersonId: null }),
    prepare: detail && can(A.ORDER.STATUS_TRANSITION, { ...own, orderStatus: "CREATED", toStatus: "PREPARING" }),
    deliver: detail && can(A.ORDER.STATUS_TRANSITION, { ...own, orderStatus: "PREPARED", toStatus: "DELIVERING" }),
    cancel: detail && can(A.ORDER.STATUS_TRANSITION, { ...own, orderStatus: "CREATED", toStatus: "CANCELLED" }),
    reopen: detail && can(A.ORDER.STATUS_REOPEN, { ...own, orderStatus: "CANCELLED", toStatus: "CREATED" }),
    deleteOrder: detail && can(A.ORDER.DELETE, own),
    deliveryPhotos: detail && can(A.ORDER.DELIVERY_PHOTO_UPLOAD, own) && can(A.ORDER.STATUS_TRANSITION, { ...own, orderStatus: "PREPARED", toStatus: "DELIVERING" }),
    payment: operations,
    paymentUpdate: detail && can(A.PAYMENT.STATUS_UPDATE, own),
    paymentPhotos: detail && can(A.ORDER.PAYMENT_PHOTO_UPLOAD, own),
    approve: detail && can(A.PAYMENT.APPROVAL_DECIDE, own),
    reconcile: operations && can(A.PAYMENT.TRANSACTION_VIEW, undefined) && can(A.PAYMENT.TRANSACTION_RECONCILE, own),
    retryQr: operations && can(A.PAYMENT.PROVIDER_REQUEST_RETRY, own),
    review: can(A.PAYMENT.REVIEW_QUEUE_VIEW, undefined),
    linkPayment: can(A.PAYMENT.REVIEW_QUEUE_VIEW, undefined) && can(A.PAYMENT.REVIEW_CASE_LINK, own),
    tracking: can(A.TRACKING.MANAGE_PAGE_VIEW, undefined),
    notifications: can(A.NOTIFICATION.PREFERENCES_VIEW, undefined),
    notificationRules: can(A.NOTIFICATION.RULES_MANAGE, undefined),
    users,
    createUser: users && can(A.USER.CREATE, undefined),
    editUser: users && can(A.USER.PROFILE_EDIT, targetUser),
    assignRole: users && can(A.USER.ROLE_ASSIGN, targetUser),
    activateUser: users && can(A.USER.ACTIVE_STATUS_UPDATE, targetUser),
    resetPassword: users && can(A.USER.PASSWORD_RESET, targetUser),
    deleteUser: users && can(A.USER.DELETE, targetUser),
    roles,
    createRole: roles && can(A.ROLE.CREATE, undefined),
    editRole: roles && can(A.ROLE.UPDATE, targetRole),
    deleteRole: roles && can(A.ROLE.DELETE, targetRole),
    calendar: can(A.CALENDAR.MANAGE_PAGE_VIEW, undefined),
    vehicles: can(A.VEHICLE.CATALOG_MANAGE_PAGE_VIEW, undefined),
    storage: can(A.STORAGE.MANAGE_VIEW, undefined),
    paymentSettings: can(A.PAYMENT.SETTINGS_VIEW, undefined),
    editPaymentSettings: can(A.PAYMENT.SETTINGS_VIEW, undefined) && can(A.PAYMENT.SETTINGS_UPDATE, undefined),
    audit: can(A.AUDIT.ORDER_HISTORY_VIEW, undefined),
  };
}
export type HelpAudience = keyof ReturnType<typeof getHelpAudience>;
