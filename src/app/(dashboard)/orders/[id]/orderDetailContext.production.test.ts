import { PhotoType } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOrderDetailContext } from "./orderDetailContext.server";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  getOrderByIdScoped: vi.fn(),
  getAssignableDrivers: vi.fn(),
  getActiveVehicleOptions: vi.fn(),
  getPaymentOperations: vi.fn(),
  getProductionCapabilities: vi.fn(),
  getProductionDetailForOrder: vi.fn(),
  getProductionSuppliers: vi.fn(),
  canMarkProductionNoStock: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("@/modules/orders/queries", () => ({
  getAssignableDrivers: mocks.getAssignableDrivers,
  getOrderByIdScoped: mocks.getOrderByIdScoped,
}));
vi.mock("@/modules/vehicles/queries", () => ({
  getActiveVehicleOptions: mocks.getActiveVehicleOptions,
}));
vi.mock("@/modules/payments/queries", () => ({
  getPaymentOperations: mocks.getPaymentOperations,
}));
vi.mock("@/modules/orders/productionQueries", () => ({
  getProductionCapabilities: mocks.getProductionCapabilities,
  getProductionDetailForOrder: mocks.getProductionDetailForOrder,
  getProductionSuppliers: mocks.getProductionSuppliers,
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

  it("loads supplierCatalog only when includeActionData is true and START_PULLING is allowed", async () => {
    mocks.requireActor.mockResolvedValue({
      id: 14,
      roleSlug: "procurement",
      isActive: true,
      permissions: [
        "order:view",
        "order:view:entire",
        "order:view:detail",
        "production:view",
        "production:view_suppliers",
        "production:create_supplier",
        "production:start_pulling",
      ],
    });
    mocks.getOrderByIdScoped.mockResolvedValue({
      success: true,
      data: {
        id: 42,
        version: 3,
        orderCode: "BH00042",
        orderStatus: "CUT_ORDER_CREATED",
        orderDelivery: "DELIVERY",
        paymentStatus: "NOT_CONFIRMED",
        createdById: 2,
        deliveryPersonId: null,
        deliveryAddress: null,
        vehicleInfo: null,
        activeProductionStage: "CUT_ORDER_CREATED",
        activeProductionNextTrack: "PULLING",
        photos: [],
      },
    });
    mocks.getProductionCapabilities.mockResolvedValue({
      canViewQueue: true,
      canViewSuppliers: true,
      canCreateSupplier: true,
    });
    mocks.getProductionDetailForOrder.mockResolvedValue({
      orderId: 42,
      orderCode: "BH00042",
      orderVersion: 3,
      case: { caseId: "c000000000000000000000001", cycle: 1, caseVersion: 1 },
      stage: "CUT_ORDER_CREATED",
      nextTrack: "PULLING",
      allowedActions: ["START_PULLING"],
      cutOrderText: "C150",
      requestedSlaText: "Trước 9h",
      supplier: null,
    });
    mocks.getProductionSuppliers.mockResolvedValue({
      items: [{ id: "c000000000000000000000050", name: "NCC A" }],
      nextAfterSupplierId: null,
    });

    const preview = await loadOrderDetailContext("42", {});
    expect(preview).toMatchObject({ found: true, access: "full", supplierCatalog: undefined });
    expect(mocks.getProductionSuppliers).not.toHaveBeenCalled();

    const actionCtx = await loadOrderDetailContext("42", { view: "actions", task: "pulling" }, { includeActionData: true });
    expect(actionCtx).toMatchObject({
      found: true,
      access: "full",
      supplierCatalog: {
        state: "ready",
        items: [{ id: "c000000000000000000000050", name: "NCC A" }],
        nextAfterSupplierId: null,
        canCreate: true,
      },
    });
    expect(mocks.getProductionSuppliers).toHaveBeenCalledOnce();
  });

  it("exposes stock task and own WAREHOUSE_RECEIPT delete for warehouse without order:view:entire", async () => {
    mocks.requireActor.mockResolvedValue({
      id: 8,
      roleSlug: "warehouse",
      isActive: true,
      permissions: [
        "order:view",
        "order:view:detail",
        "production:view",
        "production:dashboard:view",
        "production:upload_receipt",
        "production:confirm_warehouse_receipt",
      ],
    });
    mocks.getOrderByIdScoped.mockResolvedValue({
      success: true,
      data: {
        id: 202,
        version: 1,
        orderCode: "BH00004",
        orderStatus: "PULLING",
        orderDelivery: "DELIVERY",
        paymentStatus: "NOT_CONFIRMED",
        createdById: 2,
        deliveryPersonId: null,
        deliveryAddress: null,
        vehicleInfo: null,
        activeProductionStage: "PULLING",
        activeProductionNextTrack: "PULLING",
        photos: [
          { id: 1, filePath: "a.jpg", thumbnailPath: null, photoType: PhotoType.WAREHOUSE_RECEIPT, uploadedById: 8 },
          { id: 2, filePath: "b.jpg", thumbnailPath: null, photoType: PhotoType.BEFORE_DELIVERY, uploadedById: 8 },
        ],
      },
    });
    mocks.getProductionCapabilities.mockResolvedValue({
      canViewQueue: true,
      canViewSuppliers: false,
      canCreateSupplier: false,
    });
    mocks.getProductionDetailForOrder.mockResolvedValue({
      orderId: 202,
      orderCode: "BH00004",
      orderVersion: 1,
      case: { caseId: "c000000000000000000000002", cycle: 1, caseVersion: 1 },
      stage: "PULLING",
      nextTrack: "PULLING",
      allowedActions: ["UPLOAD_RECEIPT", "CONFIRM_WAREHOUSE_RECEIPT"],
      cutOrderText: "C150",
      requestedSlaText: "Trước 15h",
      supplier: { id: "c000000000000000000000050", name: "NCC A" },
    });

    const ctx = await loadOrderDetailContext("202", { view: "actions", task: "stock" }, { includeActionData: true });
    expect(ctx).toMatchObject({
      found: true,
      access: "full",
      deliveryReadOnly: true,
      allowedTransitions: [],
      canDeleteOrder: false,
      canEditBasic: false,
      canViewPaymentOperations: false,
      paymentCapabilities: { canView: false, canUpdate: false, canApprove: false },
      photoUploadCapabilities: { canUploadAny: false, canUploadBefore: false, canUploadAfter: false, canUploadReceipt: false },
      tasks: [{ id: "stock", label: "Xác nhận đã có hàng" }],
      defaultTaskSelection: { kind: "selected", taskId: "stock" },
    });
    if (ctx.found) {
      expect(ctx.photosByType[PhotoType.WAREHOUSE_RECEIPT][0]?.canDelete).toBe(true);
      expect(ctx.photosByType[PhotoType.BEFORE_DELIVERY][0]?.canDelete).toBe(false);
    }
    expect(mocks.getAssignableDrivers).not.toHaveBeenCalled();
    expect(mocks.getActiveVehicleOptions).not.toHaveBeenCalled();
    expect(mocks.getPaymentOperations).not.toHaveBeenCalled();
  });

  it("loads supplierCatalog only for procurement without order:view:entire on CUT_ORDER_CREATED pulling", async () => {
    mocks.requireActor.mockResolvedValue({
      id: 7,
      roleSlug: "procurement",
      isActive: true,
      permissions: [
        "order:view",
        "order:view:detail",
        "production:view",
        "production:dashboard:view",
        "production:view_suppliers",
        "production:create_supplier",
        "production:start_pulling",
      ],
    });
    mocks.getOrderByIdScoped.mockResolvedValue({
      success: true,
      data: {
        id: 203,
        version: 2,
        orderCode: "BH00005",
        orderStatus: "CUT_ORDER_CREATED",
        orderDelivery: "DELIVERY",
        paymentStatus: "NOT_CONFIRMED",
        createdById: 2,
        deliveryPersonId: null,
        deliveryAddress: null,
        vehicleInfo: null,
        activeProductionStage: "CUT_ORDER_CREATED",
        activeProductionNextTrack: "PULLING",
        photos: [],
      },
    });
    mocks.getProductionCapabilities.mockResolvedValue({
      canViewQueue: true,
      canViewSuppliers: true,
      canCreateSupplier: true,
    });
    mocks.getProductionDetailForOrder.mockResolvedValue({
      orderId: 203,
      orderCode: "BH00005",
      orderVersion: 2,
      case: { caseId: "c000000000000000000000003", cycle: 1, caseVersion: 1 },
      stage: "CUT_ORDER_CREATED",
      nextTrack: "PULLING",
      allowedActions: ["START_PULLING"],
      cutOrderText: "C150",
      requestedSlaText: "Trước 15h",
      supplier: null,
    });
    mocks.getProductionSuppliers.mockResolvedValue({
      items: [{ id: "c000000000000000000000050", name: "NCC A" }],
      nextAfterSupplierId: null,
    });

    const ctx = await loadOrderDetailContext("203", { view: "actions", task: "pulling" }, { includeActionData: true });
    expect(ctx).toMatchObject({
      found: true,
      deliveryReadOnly: true,
      tasks: [{ id: "pulling", label: "Đang kéo" }],
      supplierCatalog: {
        state: "ready",
        items: [{ id: "c000000000000000000000050", name: "NCC A" }],
        canCreate: true,
      },
    });
    expect(mocks.getAssignableDrivers).not.toHaveBeenCalled();
    expect(mocks.getActiveVehicleOptions).not.toHaveBeenCalled();
    expect(mocks.getPaymentOperations).not.toHaveBeenCalled();
  });

  it("keeps tasks empty and blocks WAREHOUSE_RECEIPT delete for warehouse before PULLING and at STOCK_READY", async () => {
    mocks.requireActor.mockResolvedValue({
      id: 8,
      roleSlug: "warehouse",
      isActive: true,
      permissions: [
        "order:view",
        "order:view:detail",
        "production:view",
        "production:upload_receipt",
        "production:confirm_warehouse_receipt",
      ],
    });
    mocks.getProductionCapabilities.mockResolvedValue({
      canViewQueue: true,
      canViewSuppliers: false,
      canCreateSupplier: false,
    });
    mocks.getOrderByIdScoped.mockResolvedValueOnce({
      success: true,
      data: {
        id: 204,
        version: 1,
        orderCode: "BH00006",
        orderStatus: "CUT_ORDER_CREATED",
        orderDelivery: "DELIVERY",
        paymentStatus: "NOT_CONFIRMED",
        createdById: 2,
        deliveryPersonId: null,
        deliveryAddress: null,
        vehicleInfo: null,
        activeProductionStage: "CUT_ORDER_CREATED",
        activeProductionNextTrack: "PULLING",
        photos: [],
      },
    });
    mocks.getProductionDetailForOrder.mockResolvedValueOnce(null);

    const beforePulling = await loadOrderDetailContext("204", {});
    expect(beforePulling).toMatchObject({
      found: true,
      deliveryReadOnly: true,
      tasks: [],
    });

    mocks.getOrderByIdScoped.mockResolvedValueOnce({
      success: true,
      data: {
        id: 205,
        version: 2,
        orderCode: "BH00007",
        orderStatus: "STOCK_READY",
        orderDelivery: "DELIVERY",
        paymentStatus: "NOT_CONFIRMED",
        createdById: 2,
        deliveryPersonId: null,
        deliveryAddress: null,
        vehicleInfo: null,
        activeProductionStage: "STOCK_READY",
        activeProductionNextTrack: "PULLING",
        photos: [
          { id: 3, filePath: "c.jpg", thumbnailPath: null, photoType: PhotoType.WAREHOUSE_RECEIPT, uploadedById: 8 },
        ],
      },
    });
    mocks.getProductionDetailForOrder.mockResolvedValueOnce({
      orderId: 205,
      orderCode: "BH00007",
      orderVersion: 2,
      case: { caseId: "c000000000000000000000004", cycle: 1, caseVersion: 2 },
      stage: "STOCK_READY",
      nextTrack: "PULLING",
      allowedActions: [],
      cutOrderText: "C150",
      requestedSlaText: "Trước 15h",
      supplier: { id: "c000000000000000000000050", name: "NCC A" },
    });

    const stockReady = await loadOrderDetailContext("205", {});
    expect(stockReady).toMatchObject({
      found: true,
      deliveryReadOnly: true,
      tasks: [],
    });
    if (stockReady.found) {
      expect(stockReady.photosByType[PhotoType.WAREHOUSE_RECEIPT][0]?.canDelete).toBe(false);
    }
  });
});
