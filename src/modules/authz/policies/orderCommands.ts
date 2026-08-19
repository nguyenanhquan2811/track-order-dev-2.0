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
    return { allowed: false, reason: `Missing permission: ${requiredPermission}` };
  }

  // 2. Check row-level access (can actor see this order?)
  if (!canActorAccessOrder(actor, order)) {
    return { allowed: false, reason: 'Order not in actor scope' };
  }

  // 3. Command-specific ownership rules
  switch (requiredPermission) {
    case PERMISSIONS.ORDER.UPDATE_DELIVERY:
      // Can only assign to self or reassign if already assigned to self
      // Unless has VIEW_ENTIRE (admin/coordinator)
      if (!hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE)) {
        if (order.deliveryPersonId !== null && order.deliveryPersonId !== actor.id) {
          return { allowed: false, reason: 'Cannot reassign order assigned to another driver' };
        }
      }
      break;
    // Add more command-specific rules as needed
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
    return { allowed: false, reason: "Order not in actor scope" };
  }

  if (toStatus === "CANCELLED") {
    return hasPermission(actor, PERMISSIONS.ORDER.DELETE)
      ? { allowed: true }
      : { allowed: false, reason: `Missing permission: ${PERMISSIONS.ORDER.DELETE}` };
  }

  if (order.orderStatus === "CANCELLED" && toStatus === "CREATED") {
    const canReopen = hasPermission(actor, PERMISSIONS.ORDER.CREATE) ||
      hasPermission(actor, PERMISSIONS.ORDER.UPDATE_STATUS);
    return canReopen
      ? { allowed: true }
      : { allowed: false, reason: "Missing permission to reopen order" };
  }

  if (!hasPermission(actor, PERMISSIONS.ORDER.UPDATE_STATUS)) {
    return { allowed: false, reason: `Missing permission: ${PERMISSIONS.ORDER.UPDATE_STATUS}` };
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
        ? `Missing permission: ${PERMISSIONS.ORDER.UPDATE_DELIVERY}`
        : "Missing order information/delivery update permission",
    };
  }

  return { allowed: true };
}
