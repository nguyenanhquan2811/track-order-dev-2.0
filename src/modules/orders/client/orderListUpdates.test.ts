import { describe, expect, it } from "vitest";
import type { OrderListItem } from "../types";
import { mergeOrderListUpdates } from "./orderListUpdates";

function row(id: number, version = 1): OrderListItem {
  return { id, version, createdAt: new Date("2026-09-14T00:00:00Z") } as OrderListItem;
}

describe("realtime list reconciliation", () => {
  it("removes deleted, filtered-out or no-longer-authorized rows without losing unaffected pages", () => {
    expect(mergeOrderListUpdates([row(5), row(4), row(3)], [4], [], true).map((x) => x.id)).toEqual([5, 3]);
  });
  it("inserts a new matching row and sorts timestamp ties by descending ID", () => {
    expect(mergeOrderListUpdates([row(5), row(3)], [6, 4], [row(4), row(6)], true).map((x) => x.id)).toEqual([6, 5, 4, 3]);
  });
  it("does not append unseen rows beyond the loaded cursor", () => {
    expect(mergeOrderListUpdates([row(5), row(3)], [1], [row(1)], true).map((x) => x.id)).toEqual([5, 3]);
  });
  it("keeps ascending order and leaves unseen rows beyond the loaded cursor out", () => {
    const result = mergeOrderListUpdates([row(3), row(5)], [2, 4, 6], [row(6), row(4), row(2)], true, true);
    expect(result.map((order) => order.id)).toEqual([2, 3, 4, 5]);
  });
  it("accepts old matching rows when all pages were already loaded, including an empty list", () => {
    expect(mergeOrderListUpdates([], [1], [row(1)], false)).toEqual([row(1)]);
  });
  it("keeps a newer mutation result if an old event response arrives", () => {
    expect(mergeOrderListUpdates([row(5, 3)], [5], [row(5, 2)], false)).toEqual([row(5, 3)]);
  });
});
