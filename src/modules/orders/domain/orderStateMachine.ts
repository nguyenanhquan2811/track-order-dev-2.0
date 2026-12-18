/**
 * Pure order status state machine.
 * No dependencies on auth, DB, or presentation.
 * This is the SINGLE SOURCE OF TRUTH for allowed status transitions.
 */
import type { OrderStatus, OrderDelivery } from '@prisma/client';

/**
 * Defines which status transitions are structurally allowed from each state.
 * Permission checks are handled separately by the authz layer.
 */
const ORDER_TRANSITIONS: Record<string, string[]> = {
  CREATED: ['PREPARING', 'NO_STOCK', 'CANCELLED'],
  NO_STOCK: ['PREPARING', 'CANCELLED'],
  PREPARING: ['PREPARED', 'NO_STOCK', 'CANCELLED'],
  PREPARED: ['DELIVERING', 'NO_STOCK', 'CANCELLED'],
  DELIVERING: ['DELIVERED', 'PREPARED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: ['CREATED'],
};

/**
 * SELF_PICKUP overrides: PREPARED can skip DELIVERING and go straight to DELIVERED.
 */
const SELF_PICKUP_OVERRIDES: Partial<Record<string, string[]>> = {
  PREPARED: ['DELIVERED', 'NO_STOCK', 'CANCELLED'],
};

/**
 * Get all structurally allowed next statuses from the current state.
 */
export function getAllowedStatusTransitions(
  currentStatus: OrderStatus,
  deliveryMethod: OrderDelivery,
): OrderStatus[] {
  if (deliveryMethod === 'SELF_PICKUP' && SELF_PICKUP_OVERRIDES[currentStatus]) {
    return SELF_PICKUP_OVERRIDES[currentStatus]! as OrderStatus[];
  }
  return (ORDER_TRANSITIONS[currentStatus] ?? []) as OrderStatus[];
}

/**
 * Check if a specific status transition is structurally valid.
 */
export function isValidStatusTransition(
  from: OrderStatus,
  to: OrderStatus,
  deliveryMethod: OrderDelivery,
): boolean {
  return getAllowedStatusTransitions(from, deliveryMethod).includes(to);
}

/**
 * Check if a status is terminal (no further transitions possible).
 */
export function isTerminalStatus(status: OrderStatus): boolean {
  return status === 'DELIVERED' || status === 'CANCELLED';
}
