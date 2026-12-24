"use server";

import { loadOrderDetailContext, type OrderDetailContextResult } from "./orderDetailContext.server";

export type FullOrderDetailContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

/**
 * Lazy-loads the action workspace context for an order when switching from detail view
 * without re-rendering the entire page on the server.
 */
export async function loadOrderActionContext(
  orderId: number,
  returnTo: string,
): Promise<FullOrderDetailContext | null> {
  const ctx = await loadOrderDetailContext(
    String(orderId),
    returnTo && returnTo !== "/orders" ? { view: "actions", returnTo } : { view: "actions" },
    {
      includeActionData: true,
      actionPathname: `/orders/${orderId}`,
    },
  );
  if (!ctx.found || ctx.access !== "full" || (ctx.deliveryReadOnly && ctx.tasks.length === 0)) return null;
  return ctx;
}
