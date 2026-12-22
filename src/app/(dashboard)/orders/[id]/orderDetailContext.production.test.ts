import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOrderDetailContext } from "./orderDetailContext.server";
import type { ProductionDetail } from "@/modules/orders/productionQueries";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  getOrderByIdScoped: vi.fn(),
  getOrderWarehouseReceipts: vi.fn(),
  getProductionDetailForOrder: vi.fn(),
  getProductionCapabilities: vi.fn(),
  loadProductionSupplierCatalog: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("@/modules/orders/queries", () => ({
  getAssignableDrivers: vi.fn(),
  getOrderByIdScoped: mocks.getOrderByIdScoped,
}));
vi.mock("@/modules/orders/productionQueries", () => ({
  getOrderProductionHistory: vi.fn(),
  getOrderWarehouseReceipts: mocks.getOrderWarehouseReceipts,
  getProductionCapabilities: mocks.getProductionCapabilities,
  getProductionDetailForOrder: mocks.getProductionDetailForOrder,
}));
vi.mock("../production/productionPageData", () => ({
  loadOrderProduction: vi.fn(),
  loadProductionSupplierCatalog: mocks.loadProductionSupplierCatalog,
}));

const productionFixture = {
  orderId: 42,
  orderCode: "BH00042",
  orderVersion: 7,
  case: { caseId: "c0000000000000000000000001", cycle: 2, caseVersion: 3 },
  stage: "CUT_ORDER_CREATED",
  allowedActions: ["CONFIRM_SUPPLIER_ORDER"],
  cutOrderText: "Ván gỗ · 4 tấm",
  requestedSlaText: "Giao trong tuần",
  salesOrder: { customerName: "Khách PII không được trả", originalSlaDeadline: "2026-12-20T00:00:00.000Z" },
  supplier: { id: "supplier-1", name: "NCC được phép" },
  history: [{ actorName: "Tên người dùng nội bộ" }],
} as unknown as ProductionDetail;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireActor.mockResolvedValue({ id: 11, roleSlug: "warehouse", permissions: [] });
  mocks.getOrderByIdScoped.mockResolvedValue({
    success: false,
    error: { code: "FORBIDDEN", message: "Không có quyền xem chi tiết đơn đầy đủ." },
  });
  mocks.getProductionDetailForOrder.mockResolvedValue(productionFixture);
  mocks.getProductionCapabilities.mockResolvedValue({
    canViewQueue: true,
    canViewSuppliers: true,
    canCreateSupplier: false,
  });
  mocks.loadProductionSupplierCatalog.mockResolvedValue({
    state: "ready",
    items: [{ id: "supplier-1", name: "NCC được phép" }],
    canCreate: false,
    pathname: "/orders/42",
    view: "actions",
    task: "supplier",
    search: "NCC",
    firstHref: "/orders/42?view=actions",
    nextHref: null,
    pageChanged: false,
  });
});

describe("production-only order detail context", () => {
  it.each(["/tasks/../admin", "/tasks/%2e%2e/admin", "/%74asks/../admin", "/tasks\\admin", " /tasks", "/tasks/other"])("never reaccepts an invalid task return through the legacy fallback: %s", async (returnTo) => {
    expect((await loadOrderDetailContext("42", { returnTo })).returnTo).toBe("/orders");
  });
  it("retains legacy order filters including escaped search text", async () => {
    const returnTo = "/orders?q=BH%202&taskStatus=action_needed";
    expect((await loadOrderDetailContext("42", { returnTo })).returnTo).toBe(returnTo);
  });
  it("uses the production-scoped order query, strips PII/history, and canonicalizes task return context", async () => {
    const result = await loadOrderDetailContext("42", {
      returnTo: "/tasks?group=waiting&q=BH42&caseId=client-controlled",
      caseId: "c9999999999999999999999999",
    });

    expect(mocks.getOrderByIdScoped).toHaveBeenCalledWith(expect.anything(), 42);
    expect(mocks.getProductionDetailForOrder).toHaveBeenCalledExactlyOnceWith(42);
    expect(result).toMatchObject({
      found: true,
      access: "production-only",
      returnTo: "/?work=1&group=waiting&q=BH42#order-42",
      order: { id: 42, version: 7, orderCode: "BH00042" },
    });
    if (!result.found || result.access !== "production-only") throw new Error("Expected limited production context");
    expect(result.productionDetail.salesOrder).toBeNull();
    expect(result.productionDetail).not.toHaveProperty("history");
    expect(result.productionDetail.supplier).toEqual({ id: "supplier-1", name: "NCC được phép" });
    expect(JSON.stringify(result)).not.toContain("Khách PII không được trả");
    expect(JSON.stringify(result)).not.toContain("Tên người dùng nội bộ");
    expect(mocks.loadProductionSupplierCatalog).not.toHaveBeenCalled();
  });

  it("loads the permitted supplier catalog in actions mode using only sanitized navigation inputs", async () => {
    const result = await loadOrderDetailContext("42", {
      view: "actions",
      task: "supplier",
      ncc: "NCC",
      nccAfter: "c0000000000000000000000001",
      returnTo: "/tasks?group=waiting&q=BH42&caseId=client-controlled",
      caseId: "c9999999999999999999999999",
    }, { includeActionData: true, actionPathname: "/orders/42" });

    expect(result).toMatchObject({
      found: true,
      access: "production-only",
      actionTaskSelection: { kind: "selected", action: "CONFIRM_SUPPLIER_ORDER" },
    });
    expect(mocks.getProductionDetailForOrder).toHaveBeenCalledExactlyOnceWith(42);
    expect(mocks.getProductionCapabilities).toHaveBeenCalledOnce();
    expect(mocks.loadProductionSupplierCatalog).toHaveBeenCalledWith(
      expect.objectContaining({ salesOrder: null }),
      { canViewQueue: true, canViewSuppliers: true, canCreateSupplier: false },
      "/orders/42",
      {
        view: "actions",
        ncc: "NCC",
        nccAfter: "c0000000000000000000000001",
        returnTo: "/?work=1&group=waiting&q=BH42#order-42",
      },
    );
    expect(mocks.loadProductionSupplierCatalog.mock.calls[0]?.[3]).not.toHaveProperty("caseId");
    if (!result.found || result.access !== "production-only") throw new Error("Expected limited production context");
    expect(result.supplierCatalog?.items).toEqual([{ id: "supplier-1", name: "NCC được phép" }]);
  });

  it.each(["dispatch", "pulling", "constructor", "__proto__", "toString"])("rejects an invalid or stale limited task hint without loading a replacement form: %s", async (task) => {
    const result = await loadOrderDetailContext("42", { view: "actions", task }, { includeActionData: true });

    expect(result).toMatchObject({
      found: true,
      access: "production-only",
      actionTaskSelection: { kind: "unavailable", requestedTask: task },
    });
    expect(mocks.loadProductionSupplierCatalog).not.toHaveBeenCalled();
  });

  it("returns the same not-found result when production scope does not include the order", async () => {
    mocks.getProductionDetailForOrder.mockResolvedValue(null);

    const result = await loadOrderDetailContext("42", { returnTo: "/tasks" });

    expect(result).toEqual({ found: false, returnTo: "/?work=1#order-42" });
    expect(mocks.getProductionDetailForOrder).toHaveBeenCalledExactlyOnceWith(42);
  });

  it("does not attempt a production lookup for an invalid order id", async () => {
    const result = await loadOrderDetailContext("0", { caseId: "client-case" });

    expect(result).toMatchObject({ found: false });
    expect(mocks.getProductionDetailForOrder).not.toHaveBeenCalled();
  });

  it("loads warehouse receipt photos only when requested on a received or stock-ready production-only view", async () => {
    const receipts = [{
      evidenceId: "11111111-1111-4111-8111-111111111111",
      kind: "GOODS",
      cycle: 2,
      consumedAt: "2026-12-20T08:30:00.000Z",
      viewUrl: "https://signed.example/goods",
    }];
    mocks.getOrderWarehouseReceipts.mockResolvedValue(receipts);

    const cutStage = await loadOrderDetailContext("42", {}, { includeWarehouseReceipts: true });
    expect(cutStage).toMatchObject({ found: true, access: "production-only", warehouseReceipts: [] });
    expect(mocks.getOrderWarehouseReceipts).not.toHaveBeenCalled();

    mocks.getProductionDetailForOrder.mockResolvedValue({
      ...productionFixture,
      stage: "WAREHOUSE_RECEIVED",
    });
    const withoutFlag = await loadOrderDetailContext("42", {});
    expect(withoutFlag).toMatchObject({ found: true, access: "production-only", warehouseReceipts: [] });
    expect(mocks.getOrderWarehouseReceipts).not.toHaveBeenCalled();

    const received = await loadOrderDetailContext("42", {}, { includeWarehouseReceipts: true });
    expect(received).toMatchObject({ found: true, access: "production-only", warehouseReceipts: receipts });
    expect(mocks.getOrderWarehouseReceipts).toHaveBeenCalledExactlyOnceWith(42);
  });

  it("returns an empty warehouse receipt list if loading receipts throws", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.getProductionDetailForOrder.mockResolvedValue({
      ...productionFixture,
      stage: "STOCK_READY",
    });
    mocks.getOrderWarehouseReceipts.mockRejectedValue(new Error("boom"));

    const result = await loadOrderDetailContext("42", {}, { includeWarehouseReceipts: true });
    expect(result).toMatchObject({ found: true, access: "production-only", warehouseReceipts: [] });
    expect(warnSpy).toHaveBeenCalledOnce();
    warnSpy.mockRestore();
  });
});
