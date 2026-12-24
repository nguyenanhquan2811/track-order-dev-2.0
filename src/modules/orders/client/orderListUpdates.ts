import type { OrderListItem, SerializedOrderListItem } from "../types";

export function deserializeOrderListItem(order: SerializedOrderListItem): OrderListItem {
  return {
    ...order,
    createdAt: new Date(order.createdAt),
    slaDeadline: new Date(order.slaDeadline),
    latestProductionCase: order.latestProductionCase
      ? {
          ...order.latestProductionCase,
          closedAt: order.latestProductionCase.closedAt
            ? new Date(order.latestProductionCase.closedAt)
            : null,
        }
      : null,
  };
}

function newestFirst(a: OrderListItem, b: OrderListItem) {
  return b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id;
}

/** Do not insert an unseen row beyond the loaded cursor: that would leave a gap. */
export function mergeOrderListUpdates(
  current: OrderListItem[], changedIds: number[], updates: OrderListItem[], hasMore: boolean, oldestFirst = false,
): OrderListItem[] {
  const compare = oldestFirst ? (a: OrderListItem, b: OrderListItem) => newestFirst(b, a) : newestFirst;
  const changed = new Set(changedIds);
  const known = new Map(current.map((order) => [order.id, order]));
  const tail = current.at(-1);
  const rows = current.filter((order) => !changed.has(order.id));
  for (const update of updates) {
    const existing = known.get(update.id);
    if (existing || !hasMore || (tail && compare(update, tail) <= 0)) {
      rows.push(existing && existing.version > update.version ? existing : update);
    }
  }
  return rows.sort(compare);
}
