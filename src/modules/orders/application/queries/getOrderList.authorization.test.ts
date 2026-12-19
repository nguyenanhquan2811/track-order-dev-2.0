import { describe, expect, it } from "vitest";
import { buildOrderListWhere, encodeOrderCursor } from "./getOrderList";
import type { Actor } from "@/modules/authz/domain/actor";
import { PERMISSIONS } from "@/permissions/registry";

const actor = (permissions: string[]): Actor => ({
  id: 7,
  name: "Test actor",
  phone: "0900000000",
  roleId: 2,
  roleSlug: "custom",
  permissions,
  isActive: true,
});

describe("getOrderList authorization boundary", () => {
  it("fails closed before planning a query without order.list.view", () => {
    const result = buildOrderListWhere(actor([]), {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.code).toBe("FORBIDDEN");
  });

  it.each([["newest", "lt"], ["oldest", "gt"]])("paginates %s by creation time and ID", (sort, comparison) => {
    const createdAt = new Date("2026-09-14T00:00:00Z");
    const cursor = encodeOrderCursor({ createdAt, id: 5 });
    const result = buildOrderListWhere(actor([PERMISSIONS.ORDER.VIEW]), { sort, cursor });
    expect(result.success && result.data.where).toMatchObject({
      AND: expect.arrayContaining([{ OR: [
        { createdAt: { [comparison]: createdAt } },
        { createdAt, id: { [comparison]: 5 } },
      ] }]),
    });
  });

  it("accepts both list permission branches", () => {
    expect(buildOrderListWhere(actor([PERMISSIONS.ORDER.VIEW]), {}).success).toBe(true);
    expect(buildOrderListWhere(actor([PERMISSIONS.ORDER.UPDATE_DELIVERY]), {}).success).toBe(true);
  });
});
