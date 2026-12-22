import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOrderDetailContext } from "./orderDetailContext.server";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  getOrderByIdScoped: vi.fn(),
  getProductionDetailForOrder: vi.fn(),
  canMarkProductionNoStock: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("@/modules/orders/queries", () => ({
  getAssignableDrivers: vi.fn(),
  getOrderByIdScoped: mocks.getOrderByIdScoped,
}));
vi.mock("@/modules/orders/productionQueries", () => ({
  getProductionDetailForOrder: mocks.getProductionDetailForOrder,
  canMarkProductionNoStock: mocks.canMarkProductionNoStock,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireActor.mockResolvedValue({ id: 11, roleSlug: "warehouse", permissions: [] });
  mocks.getOrderByIdScoped.mockResolvedValue({
    success: false,
    error: { code: "FORBIDDEN", message: "Không có quyền xem chi tiết đơn đầy đủ." },
  });
});

describe("orderDetailContext without production-only frame", () => {
  it.each(["/tasks/../admin", "/tasks/%2e%2e/admin", "/%74asks/../admin", "/tasks\\admin", " /tasks", "/tasks/other"])(
    "never reaccepts an invalid task return through the legacy fallback: %s",
    async (returnTo) => {
      expect((await loadOrderDetailContext("42", { returnTo })).returnTo).toBe("/orders");
    },
  );

  it("retains legacy order filters including escaped search text", async () => {
    const returnTo = "/orders?q=BH%202&taskStatus=action_needed";
    expect((await loadOrderDetailContext("42", { returnTo })).returnTo).toBe(returnTo);
  });

  it("returns not found when actor lacks full order detail access (no production-only fallback)", async () => {
    const result = await loadOrderDetailContext("42", { returnTo: "/tasks?group=waiting&q=BH42" });
    expect(result).toEqual({ found: false, returnTo: "/?work=1&group=waiting&q=BH42#order-42" });
    expect(mocks.getProductionDetailForOrder).not.toHaveBeenCalled();
  });

  it("does not query order for an invalid order id", async () => {
    const result = await loadOrderDetailContext("0", { caseId: "client-case" });
    expect(result).toMatchObject({ found: false });
    expect(mocks.getOrderByIdScoped).not.toHaveBeenCalled();
  });
});
