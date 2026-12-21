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
const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  CREATED: ['PREPARING', 'NO_STOCK', 'CANCELLED'],
  NO_STOCK: ['CUT_ORDER_CREATED', 'CANCELLED'],
  CUT_ORDER_CREATED: ['SUPPLIER_ORDERED', 'CANCELLED'],
  SUPPLIER_ORDERED: ['PULLING', 'CANCELLED'],
  PULLING: ['WAREHOUSE_RECEIVED', 'CANCELLED'],
  WAREHOUSE_RECEIVED: ['STOCK_READY', 'CANCELLED'],
  STOCK_READY: ['PREPARING', 'CANCELLED'],
  PREPARING: ['PREPARED', 'NO_STOCK', 'CANCELLED'],
  PREPARED: ['DELIVERING', 'NO_STOCK', 'CANCELLED'],
  DELIVERING: ['DELIVERED', 'PREPARED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: ['CREATED'],
};

/**
 * SELF_PICKUP overrides: PREPARED can skip DELIVERING and go straight to DELIVERED.
 */
const SELF_PICKUP_OVERRIDES: Partial<Record<OrderStatus, OrderStatus[]>> = {
  PREPARED: ['DELIVERED', 'NO_STOCK', 'CANCELLED'],
};

/**
 * Official order statuses belonging to the active production / out-of-stock branch.
 */
export const PRODUCTION_BRANCH_ORDER_STATUSES: readonly OrderStatus[] = [
  'NO_STOCK',
  'CUT_ORDER_CREATED',
  'SUPPLIER_ORDERED',
  'PULLING',
  'WAREHOUSE_RECEIVED',
  'STOCK_READY',
] as const;

export function isProductionBranchStatus(status: OrderStatus): boolean {
  return PRODUCTION_BRANCH_ORDER_STATUSES.includes(status);
}

/**
 * Get all structurally allowed next statuses from the current state.
 */
export function getAllowedStatusTransitions(
  currentStatus: OrderStatus,
  deliveryMethod: OrderDelivery,
): OrderStatus[] {
  if (deliveryMethod === 'SELF_PICKUP' && SELF_PICKUP_OVERRIDES[currentStatus]) {
    return [...SELF_PICKUP_OVERRIDES[currentStatus]!];
  }
  return [...(ORDER_TRANSITIONS[currentStatus] ?? [])];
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
 * Check if a status is terminal (no further forward transitions; CANCELLED may only reopen).
 */
export function isTerminalStatus(status: OrderStatus): boolean {
  return status === 'DELIVERED' || status === 'CANCELLED';
}
