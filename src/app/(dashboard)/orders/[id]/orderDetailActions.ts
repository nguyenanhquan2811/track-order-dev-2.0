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
  if (!ctx.found || ctx.access !== "full" || ctx.deliveryReadOnly) return null;
  return ctx;
}

export async function loadProductionOnlyActionContext(orderId: number, returnTo: string, task: string) {
  const ctx = await loadOrderDetailContext(String(orderId), { view: "actions", task, returnTo }, {
    includeActionData: true,
    actionPathname: `/orders/${orderId}`,
  });
  return ctx.found && ctx.access === "production-only" ? ctx : null;
}
