import "server-only";
import type { Actor } from "../domain/actor";
import { hasPermission } from "../domain/actor";
import { AUTHZ_PERMISSIONS } from "../domain/permissions";
import { PERMISSIONS } from "@/permissions/registry";

/**
 * Builds a Prisma `where` clause that restricts order visibility based on the actor's permissions.
 * 
 * This is the SINGLE SOURCE OF TRUTH for order visibility.
 * Use this in: list, detail, dashboard, audit, realtime, and all commands.
 */
export function buildOrderVisibilityWhere(
  actor: Actor,
  view?: 'list' | 'detail'
): Record<string, unknown> {
  // Users with VIEW_ENTIRE see everything
  if (
    hasPermission(actor, AUTHZ_PERMISSIONS.ORDER.VIEW_ENTIRE) ||
    hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
  ) {
    return {};
  }

  // User has CREATE permission
  if (actor.permissions.includes(PERMISSIONS.ORDER.CREATE)) {
    return { createdById: actor.id };
  }

  // User has UPDATE_DELIVERY permission (deliveryPerson)
  if (actor.permissions.includes(PERMISSIONS.ORDER.UPDATE_DELIVERY)) {
    if (view === 'detail') {
      return {
        OR: [
          { deliveryPersonId: actor.id }
        ]
      }
    } else {
      return {
        OR: [
          { deliveryPersonId: actor.id },
          { deliveryPersonId: null }
        ],
      };
    }
  }

  return {
    OR: [
      { createdById: actor.id },
      { deliveryPersonId: actor.id },
    ],
  };
}

/**
 * Checks if an actor can access a specific order.
 * Used for detail views and command pre-checks.
 */
export function canActorAccessOrder(
  actor: Actor,
  order: { createdById: number; deliveryPersonId: number | null },
): boolean {
  if (
    hasPermission(actor, AUTHZ_PERMISSIONS.ORDER.VIEW_ENTIRE) ||
    hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
  ) {
    return true;
  }
  if (actor.roleSlug === 'sales') return order.createdById === actor.id;
  if (actor.roleSlug === 'delivery') {
    return order.deliveryPersonId === actor.id || order.deliveryPersonId === null;
  }
  if (order.createdById === actor.id) return true;
  if (order.deliveryPersonId === actor.id) return true;
  return false;
}
