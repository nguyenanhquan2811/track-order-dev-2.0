import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/modules/authz/domain/actor";
const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/infrastructure/db", () => ({ prisma: { order: { findMany: mocks.findMany } } }));
import { getOrderListUpdates } from "./getOrderList";
const actor: Actor = { id: 7, name: "Sales", phone: "", roleId: 2, roleSlug: "sales", permissions: ["order:view"], isActive: true };

describe("delta list authorization", () => {
  beforeEach(() => { mocks.findMany.mockReset(); mocks.findMany.mockResolvedValue([]); });
  it("combines IDs with current visibility and filters, independent of pagination cursor", async () => {
    const result = await getOrderListUpdates(actor, { status: "DELIVERED", cursor: "old-cursor" }, [10, 11]);
    expect(result).toMatchObject({ success: true, data: { orders: [], changedIds: [10, 11] } });
    const query = mocks.findMany.mock.calls[0][0];
    expect(query.where.AND).toEqual([
      { AND: [{ OR: [{ createdById: 7 }, { deliveryPersonId: 7 }] }, { orderStatus: "DELIVERED" }] },
      { id: { in: [10, 11] } },
    ]);
  });
  it("does not read data without list permission", async () => {
    expect(await getOrderListUpdates({ ...actor, permissions: [] }, {}, [10])).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
  it.each([[], [0], ["oops"], Array.from({ length: 101 }, (_, i) => i + 1)])("rejects invalid or unbounded IDs", async (...ids) => {
    expect(await getOrderListUpdates(actor, {}, ids)).toMatchObject({ success: false });
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});
