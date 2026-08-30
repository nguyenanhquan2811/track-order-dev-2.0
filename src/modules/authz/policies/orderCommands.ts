import "server-only";
import type { Actor } from "../domain/actor";
import { hasPermission } from "../domain/actor";
import { canActorAccessOrder } from "./orderVisibility";
import { PERMISSIONS, type PermissionCode } from "@/permissions/registry";

interface OrderContext {
  createdById: number;
  deliveryPersonId: number | null;
  orderStatus: string;
  paymentStatus: string;
}

interface AuthorizationResult {
  allowed: boolean;
  reason?: string;
}

interface DeliveryInfoPatch {
  deliveryAddress?: string | null;
  vehicleInfo?: string | null;
  dispatchNote?: string | null;
}

/**
 * Central authorization check for order commands.
 * Checks: permission + row scope + ownership.
 */
export function authorizeOrderCommand(
  actor: Actor,
  requiredPermission: PermissionCode,
  order: OrderContext,
): AuthorizationResult {
  // 1. Check global permission
  if (!hasPermission(actor, requiredPermission)) {
    return { allowed: false, reason: "Bạn không có quyền thực hiện thao tác này." };
  }

  // 2. Check row-level access (can actor see this order?)
  if (!canActorAccessOrder(actor, order)) {
    return { allowed: false, reason: "Bạn không có quyền truy cập đơn hàng này." };
  }

  // 3. Command-specific ownership rules
  switch (requiredPermission) {
    case PERMISSIONS.ORDER.UPDATE_DELIVERY:
      // Can only assign to self or reassign if already assigned to self
      // Unless has VIEW_ENTIRE (admin/coordinator)
      if (
        !hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE) &&
        !hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
      ) {
        if (order.deliveryPersonId !== null && order.deliveryPersonId !== actor.id) {
          return { allowed: false, reason: "Không thể phân công lại đơn hàng đang được giao cho người khác." };
        }
      }
      break;
    // Add more command-specific rules as needed
  }

  return { allowed: true };
}

/**
 * Field-level authorization for delivery information.
 * Address/dispatch note stay coordinator-owned; vehicle information can also
 * be maintained by the delivery actor within the actor's row scope.
 */
export function authorizeOrderDeliveryInfoPatch(
  actor: Actor,
  order: OrderContext,
  patch: DeliveryInfoPatch,
): AuthorizationResult {
  const hasCoordinatorFields =
    patch.deliveryAddress !== undefined || patch.dispatchNote !== undefined;

  if (hasCoordinatorFields) {
    const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_INFOR, order);
    if (!authorization.allowed) return authorization;
  }

  if (patch.vehicleInfo !== undefined) {
    const requiredPermission = hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
      ? PERMISSIONS.ORDER.UPDATE_INFOR
      : PERMISSIONS.ORDER.UPDATE_DELIVERY;
    const authorization = authorizeOrderCommand(actor, requiredPermission, order);
    if (!authorization.allowed) return authorization;
  }

  return { allowed: true };
}

/**
 * Permission matrix for an order status transition. Structural validity stays
 * in the pure order state machine; this policy owns permission + row scope.
 */
export function authorizeOrderStatusTransition(
  actor: Actor,
  order: OrderContext,
  toStatus: string,
): AuthorizationResult {
  if (!canActorAccessOrder(actor, order)) {
    return { allowed: false, reason: "Bạn không có quyền truy cập đơn hàng này." };
  }

  if (toStatus === "CANCELLED") {
    if (!hasPermission(actor, PERMISSIONS.ORDER.UPDATE_STATUS)) {
      return { allowed: false, reason: "Bạn không có quyền hủy đơn hàng này." };
    }
    return { allowed: true };
  }

  if (order.orderStatus === "CANCELLED" && toStatus === "CREATED") {
    return (
      (hasPermission(actor, PERMISSIONS.ORDER.CREATE) && actor.id === order.createdById) ||
      hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR) ||
      hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE)
    )
      ? { allowed: true }
      : { allowed: false, reason: "Bạn không có quyền mở lại đơn hàng này." };
  }

  if (!hasPermission(actor, PERMISSIONS.ORDER.UPDATE_STATUS)) {
    return { allowed: false, reason: "Bạn không có quyền cập nhật trạng thái đơn hàng." };
  }

  const needsDeliveryPermission = order.orderStatus === "PREPARED" || order.orderStatus === "DELIVERING";
  const hasCompanionPermission = needsDeliveryPermission
    ? hasPermission(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY)
    : hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR) ||
    hasPermission(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY);
  if (!hasCompanionPermission) {
    return {
      allowed: false,
      reason: needsDeliveryPermission
        ? "Bạn không có quyền cập nhật thông tin giao hàng."
        : "Bạn không có quyền cập nhật thông tin đơn hàng hoặc giao hàng.",
    };
  }

  return { allowed: true };
}
