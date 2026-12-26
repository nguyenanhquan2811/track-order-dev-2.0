import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  OrderComplaintIssueType,
  OrderComplaintLogAction,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderDelivery,
  OrderStatus,
  OrderType,
  PaymentStatus,
  TypeNotification,
} from "@prisma/client";
import type { Actor } from "@/modules/authz";
import { NOTIFICATION_EVENT_CODES as E } from "@/modules/notifications/catalog";
import { canReceiveNotificationEvent } from "@/modules/notifications/recipients/audiencePolicy";

const mocks = vi.hoisted(() => {
  const lockSequence: string[] = [];
  const tx = {
    $queryRaw: vi.fn(),
    order: {
      findUnique: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    orderComplaint: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    orderComplaintLog: {
      create: vi.fn(),
      createMany: vi.fn(),
    },
    orderProductionCase: {
      updateMany: vi.fn(),
    },
    orderStatusLog: {
      create: vi.fn(),
    },
  };
  return {
    lockSequence,
    tx,
    transaction: vi.fn(),
    requireActor: vi.fn(),
    lockOrder: vi.fn(),
    prepareNotifications: vi.fn(),
    publishMutation: vi.fn(),
    calculateSla: vi.fn(),
    findUniqueComplaint: vi.fn(),
    signPhotoPaths: vi.fn(),
    revalidatePath: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    orderComplaint: { findUnique: mocks.findUniqueComplaint },
  },
}));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock("@/modules/authz", () => ({
  requireActor: mocks.requireActor,
  AuthorizationError: class AuthorizationError extends Error {
    constructor(message: string, public code = "FORBIDDEN") { super(message); }
  },
}));
vi.mock("@/modules/orders/application/commands/orderMutationConcurrency", () => ({
  lockOrderForMutation: mocks.lockOrder,
}));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({
  prepareOrderNotifications: mocks.prepareNotifications,
}));
vi.mock("@/modules/orders/application/commands/mutationSupport", () => ({
  publishCommittedOrderMutation: mocks.publishMutation,
}));
vi.mock("@/shared/utils/sla", () => ({
  calculateSlaDeadline: mocks.calculateSla,
}));
vi.mock("@/modules/orders/server/photoUrls", () => ({
  signPhotoPaths: mocks.signPhotoPaths,
}));

import {
  cancelComplaintCommand,
  decideComplaintCommand,
  syncComplaintAutoResolveOnChildDelivery,
} from "./commands/complaintCommands";
import { getComplaintDetail } from "./queries/complaintQueries";

const salesA: Actor = {
  id: 2, name: "Sales A", phone: "0002", roleId: 2, roleSlug: "sales", isActive: true,
  permissions: [
    "order:view", "order:create", "order:view:detail",
    "complaint:view", "complaint:create", "complaint:update", "complaint:close", "complaint:cancel",
  ],
};
const salesB: Actor = { ...salesA, id: 3, name: "Sales B", phone: "0003" };
const warehouse: Actor = {
  id: 7, name: "Warehouse", phone: "0007", roleId: 7, roleSlug: "warehouse", isActive: true,
  permissions: ["order:view", "order:view:entire", "order:view:detail", "complaint:view", "complaint:review", "complaint:cancel"],
};
const coordinator: Actor = {
  id: 4, name: "Coordinator", phone: "0004", roleId: 3, roleSlug: "coordinator", isActive: true,
  permissions: ["order:view", "order:view:detail", "order:update:infor", "order:update:delivery", "complaint:view"],
};
const driver1: Actor = {
  id: 5, name: "Driver 1", phone: "0005", roleId: 4, roleSlug: "delivery", isActive: true,
  permissions: ["order:view", "order:view:detail", "order:update:status", "order:update:delivery", "complaint:view"],
};
const driver2: Actor = { ...driver1, id: 6, name: "Driver 2", phone: "0006" };

function complaintDetailRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 100,
    orderId: 10,
    sequence: 1,
    code: "KN1",
    status: OrderComplaintStatus.INVESTIGATING,
    verdict: null,
    issueType: null,
    resolution: null,
    note: "Thiếu 2 cây",
    resolutionNote: null,
    cancellationReason: null,
    cancelledAt: null,
    resolvedAt: null,
    closedAt: null,
    version: 1,
    createdAt: new Date("2026-12-24T01:00:00Z"),
    updatedAt: new Date("2026-12-24T02:00:00Z"),
    createdBy: { id: salesA.id, name: salesA.name },
    cancelledBy: null,
    order: {
      id: 10,
      orderCode: "BH12345",
      customerName: "Khách A",
      orderType: OrderType.NORMAL4,
      orderDelivery: OrderDelivery.DELIVERY,
      orderStatus: OrderStatus.DELIVERED,
      deliveryAddress: "123 Lê Lợi",
      deliveredAt: new Date("2026-12-23T10:00:00Z"),
      createdById: salesA.id,
      createdBy: { name: salesA.name },
      deliveryPerson: { name: driver1.name },
      epodSnapshot: null,
      photos: [],
    },
    replacementOrder: null,
    photos: [],
    logs: [],
    ...overrides,
  };
}

describe("complaint workflow security, locking, and notification routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.lockSequence.length = 0;
    mocks.transaction.mockImplementation(async (cb) => cb(mocks.tx));
    mocks.prepareNotifications.mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
    mocks.signPhotoPaths.mockResolvedValue({ success: true, data: [] });
    mocks.calculateSla.mockResolvedValue(new Date("2026-12-25T10:00:00Z"));
  });

  it("blocks delivery users from reading unrelated complaints without a KN child order", async () => {
    mocks.findUniqueComplaint.mockResolvedValue(complaintDetailRow({ replacementOrder: null }));
    const res = await getComplaintDetail(driver1, 100);
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.code).toBe("FORBIDDEN");
  });

  it("allows assigned driver and blocks other drivers on a KN complaint", async () => {
    mocks.findUniqueComplaint.mockResolvedValue(complaintDetailRow({
      status: OrderComplaintStatus.PROCESSING,
      replacementOrder: {
        id: 99, orderCode: "BH12345-KN1", orderStatus: OrderStatus.DELIVERING,
        deliveryPersonId: driver1.id, deliveryPerson: { name: driver1.name },
        slaDeadline: new Date("2026-12-25T10:00:00Z"),
      },
    }));
    await expect(getComplaintDetail(driver1, 100)).resolves.toMatchObject({ success: true });
    await expect(getComplaintDetail(driver2, 100)).resolves.toMatchObject({
      success: false, error: { code: "FORBIDDEN" },
    });
  });

  it("blocks Sales B from reading Sales A complaint", async () => {
    mocks.findUniqueComplaint.mockResolvedValue(complaintDetailRow());
    await expect(getComplaintDetail(salesB, 100)).resolves.toMatchObject({
      success: false, error: { code: "FORBIDDEN" },
    });
  });

  it("spawns BH12345-KN1 at PREPARED owned by root Sales with no amount when Warehouse picks COMPENSATE", async () => {
    mocks.requireActor.mockResolvedValue(warehouse);
    mocks.tx.orderComplaint.findUnique.mockResolvedValue({
      id: 100, orderId: 10, sequence: 1, code: "KN1",
      status: OrderComplaintStatus.INVESTIGATING,
      resolution: null, replacementOrderId: null, note: "Thiếu 2 cây", version: 2,
      order: {
        id: 10, orderCode: "BH12345", customerName: "Khách A",
        orderType: OrderType.NORMAL4, orderDelivery: OrderDelivery.DELIVERY,
        orderStatus: OrderStatus.DELIVERED, deliveryAddress: "123 Lê Lợi",
        deliveryPersonId: driver1.id, createdById: salesA.id, parentOrderId: null,
      },
      replacementOrder: null,
    });
    mocks.tx.order.create.mockResolvedValue({ id: 99, orderCode: "BH12345-KN1", version: 0 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 500 });
    mocks.tx.orderComplaint.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderComplaintLog.createMany.mockResolvedValue({ count: 2 });

    const res = await decideComplaintCommand({
      complaintId: 100,
      version: 2,
      verdict: OrderComplaintVerdict.VALID,
      issueType: OrderComplaintIssueType.QUANTITY,
      resolution: OrderComplaintResolution.COMPENSATE,
      resolutionNote: "Xác nhận thiếu 2 cây, xuất bù.",
      replacementOrderDelivery: OrderDelivery.SELF_PICKUP,
    });

    expect(res).toMatchObject({
      success: true,
      data: {
        status: OrderComplaintStatus.PROCESSING,
        replacementOrderId: 99,
        replacementOrderCode: "BH12345-KN1",
      },
    });
    expect(mocks.tx.order.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderCode: "BH12345-KN1",
        orderDelivery: OrderDelivery.SELF_PICKUP,
        orderStatus: OrderStatus.PREPARED,
        createdById: salesA.id,
        parentOrderId: 10,
        totalAmount: null,
        deliveryPersonId: null,
        vehicleInfo: null,
      }),
    }));
    expect(mocks.publishMutation).toHaveBeenCalledWith(
      warehouse,
      expect.objectContaining({
        orderId: 99,
        orderCode: "BH12345-KN1",
        typeNotification: TypeNotification.CREATE_ORDER,
        logId: 500,
      }),
    );
    expect(mocks.publishMutation).toHaveBeenCalledWith(
      warehouse,
      expect.objectContaining({
        orderId: 10,
        orderCode: "BH12345",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY,
        recipients: [],
      }),
    );
  });

  it("locks child order BEFORE complaint on cancel to avoid AB-BA deadlock and auto-cancels child order", async () => {
    mocks.requireActor.mockResolvedValue(salesA);
    mocks.tx.orderComplaint.findUnique
      .mockResolvedValueOnce({ replacementOrderId: 99 })
      .mockResolvedValueOnce({
        id: 100, orderId: 10, code: "KN1",
        status: OrderComplaintStatus.PROCESSING,
        resolution: OrderComplaintResolution.COMPENSATE,
        replacementOrderId: 99, version: 3,
        order: { id: 10, orderCode: "BH12345", createdById: salesA.id, deliveryPersonId: driver1.id },
        replacementOrder: { id: 99, orderCode: "BH12345-KN1", orderStatus: OrderStatus.DELIVERING, deliveryPersonId: driver1.id, version: 2 },
      });
    mocks.lockOrder.mockImplementation(async () => {
      mocks.lockSequence.push("order");
      return {
        id: 99, orderCode: "BH12345-KN1", orderStatus: OrderStatus.DELIVERING,
        paymentStatus: PaymentStatus.NOT_CONFIRMED, deliveryPersonId: driver1.id, version: 2,
      };
    });
    mocks.tx.$queryRaw.mockImplementation(async () => {
      mocks.lockSequence.push("complaint");
      return [{ id: 100 }];
    });
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderProductionCase.updateMany.mockResolvedValue({ count: 0 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 501 });
    mocks.tx.orderComplaint.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderComplaintLog.create.mockResolvedValue({ id: 601 });

    const res = await cancelComplaintCommand({
      complaintId: 100, version: 3, reason: "Khách báo tìm thấy hàng rồi.",
    });

    expect(res).toMatchObject({ success: true, data: { cancelledChildOrderId: 99 } });
    expect(mocks.lockSequence).toEqual(["order", "complaint"]);
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 99, version: 2 },
      data: { orderStatus: OrderStatus.CANCELLED, version: { increment: 1 } },
    });
  });

  it("blocks cancel when complaint is RESOLVED or child order is DELIVERED", async () => {
    mocks.requireActor.mockResolvedValue(warehouse);
    mocks.tx.orderComplaint.findUnique
      .mockResolvedValueOnce({ replacementOrderId: 99 })
      .mockResolvedValueOnce({
        id: 100, orderId: 10, code: "KN1",
        status: OrderComplaintStatus.PROCESSING,
        resolution: OrderComplaintResolution.EXCHANGE,
        replacementOrderId: 99, version: 3,
        order: { id: 10, orderCode: "BH12345", createdById: salesA.id, deliveryPersonId: null },
        replacementOrder: { id: 99, orderCode: "BH12345-KN1", orderStatus: OrderStatus.DELIVERED, deliveryPersonId: driver1.id, version: 4 },
      });
    mocks.lockOrder.mockResolvedValue({
      id: 99, orderCode: "BH12345-KN1", orderStatus: OrderStatus.DELIVERED,
      paymentStatus: PaymentStatus.NOT_CONFIRMED, deliveryPersonId: driver1.id, version: 4,
    });

    const res = await cancelComplaintCommand({
      complaintId: 100, version: 3, reason: "Huỷ muộn",
    });
    expect(res.success).toBe(false);
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("skips log and notification if auto-resolve updateMany affects 0 rows", async () => {
    mocks.tx.$queryRaw.mockResolvedValue([{
      id: 100, code: "KN1", status: OrderComplaintStatus.PROCESSING,
      resolution: OrderComplaintResolution.COMPENSATE, version: 3,
    }]);
    mocks.tx.orderComplaint.updateMany.mockResolvedValue({ count: 0 });

    const synced = await syncComplaintAutoResolveOnChildDelivery(mocks.tx as never, {
      childOrderId: 99, childOrderCode: "BH12345-KN1",
      rootOrderId: 10, rootOrderCode: "BH12345", orderCreatorId: salesA.id,
      deliveredAt: new Date("2026-12-25T08:00:00Z"), actor: { id: driver1.id, name: driver1.name },
    });
    expect(synced).toEqual({ eventDrafts: [], complaintId: null });
    expect(mocks.tx.orderComplaint.findUnique).not.toHaveBeenCalled();
    expect(mocks.tx.orderComplaintLog.create).not.toHaveBeenCalled();

    mocks.tx.orderComplaint.updateMany.mockResolvedValue({ count: 1 });
    const ok = await syncComplaintAutoResolveOnChildDelivery(mocks.tx as never, {
      childOrderId: 99, childOrderCode: "BH12345-KN1",
      rootOrderId: 10, rootOrderCode: "BH12345", orderCreatorId: salesA.id,
      deliveredAt: new Date("2026-12-25T08:00:00Z"), actor: { id: driver1.id, name: driver1.name },
    });
    expect(ok.complaintId).toBe(100);
    expect(ok.eventDrafts).toHaveLength(1);
    expect(mocks.tx.orderComplaintLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: OrderComplaintLogAction.AUTO_RESOLVED_BY_DELIVERY }),
    }));
  });

  it("allows custom warehouse role without order:view:entire to view and cancel complaints", async () => {
    const customWarehouse: Actor = {
      id: 77,
      name: "Custom QC",
      phone: "0077",
      roleId: 9,
      roleSlug: "custom_qc",
      isActive: true,
      permissions: ["complaint:view", "complaint:review", "complaint:cancel"],
    };
    mocks.findUniqueComplaint.mockResolvedValue(complaintDetailRow());
    await expect(getComplaintDetail(customWarehouse, 100)).resolves.toMatchObject({
      success: true,
      data: { capabilities: { canReview: true, canCancel: true } },
    });

    mocks.requireActor.mockResolvedValue(customWarehouse);
    mocks.tx.orderComplaint.findUnique
      .mockResolvedValueOnce({ replacementOrderId: null })
      .mockResolvedValueOnce({
        id: 100, orderId: 10, code: "KN1",
        status: OrderComplaintStatus.INVESTIGATING,
        resolution: null, replacementOrderId: null, version: 1,
        order: { id: 10, orderCode: "BH12345", createdById: salesA.id, deliveryPersonId: null },
        replacementOrder: null,
      });
    mocks.tx.orderComplaint.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderComplaintLog.create.mockResolvedValue({ id: 700 });

    await expect(
      cancelComplaintCommand({ complaintId: 100, version: 1, reason: "Khách rút yêu cầu" }),
    ).resolves.toMatchObject({ success: true });
  });

  it("routes complaint notifications strictly to the intended audiences", () => {
    const base = {
      typeNotification: TypeNotification.COMPLAINT_ACTIVITY,
      orderId: 10,
      orderCode: "BH12345",
      orderCreatorId: salesA.id,
      currentDeliveryPersonId: null,
      oldDeliveryPersonId: null,
      newDeliveryPersonId: null,
      actor: { id: salesA.id, name: salesA.name },
      logId: null,
      toStatus: null,
      toPayment: null,
    };

    expect(canReceiveNotificationEvent(warehouse, { ...base, eventCode: E.COMPLAINT_UPDATED }, ["complaint:review"])).toBe(true);
    expect(canReceiveNotificationEvent(salesB, { ...base, eventCode: E.COMPLAINT_UPDATED }, ["complaint:review"])).toBe(false);
    expect(canReceiveNotificationEvent(salesA, { ...base, eventCode: E.COMPLAINT_INFORMED }, ["complaint:view"])).toBe(true);
    expect(canReceiveNotificationEvent(salesB, { ...base, eventCode: E.COMPLAINT_INFORMED }, ["complaint:view"])).toBe(false);
    expect(canReceiveNotificationEvent(driver1, { ...base, eventCode: E.COMPLAINT_INFORMED }, ["complaint:view"])).toBe(false);

    const processingEvent = {
      ...base,
      orderId: 99,
      orderCode: "BH12345-KN1",
      eventCode: E.COMPLAINT_PROCESSING,
      hasReplacementOrder: true,
      toStatus: OrderStatus.PREPARED,
    };
    const processingPerms = ["order:update:infor", "order:update:delivery", "complaint:view"];
    const customDispatchOnly: Actor = {
      id: 77,
      name: "Custom Dispatch",
      phone: "0099",
      roleId: 12,
      roleSlug: "custom_dispatch",
      isActive: true,
      permissions: ["order:update:infor"],
    };
    expect(canReceiveNotificationEvent(coordinator, processingEvent, processingPerms)).toBe(true);
    expect(canReceiveNotificationEvent(customDispatchOnly, processingEvent, processingPerms)).toBe(true);
    expect(canReceiveNotificationEvent(salesA, processingEvent, processingPerms)).toBe(true);
    expect(canReceiveNotificationEvent(driver1, processingEvent, processingPerms)).toBe(true);
    expect(canReceiveNotificationEvent(driver2, processingEvent, processingPerms)).toBe(true);
    expect(canReceiveNotificationEvent(salesB, processingEvent, processingPerms)).toBe(false);

    const cancelledWithDriver = {
      ...base, eventCode: E.COMPLAINT_CANCELLED, hasReplacementOrder: true, currentDeliveryPersonId: driver1.id,
    };
    const cancelPerms = ["complaint:view", "complaint:review", "order:update:infor", "order:update:delivery"];
    expect(canReceiveNotificationEvent(salesA, cancelledWithDriver, cancelPerms)).toBe(true);
    expect(canReceiveNotificationEvent(warehouse, cancelledWithDriver, cancelPerms)).toBe(true);
    expect(canReceiveNotificationEvent(coordinator, cancelledWithDriver, cancelPerms)).toBe(true);
    expect(canReceiveNotificationEvent(driver1, cancelledWithDriver, cancelPerms)).toBe(true);
    expect(canReceiveNotificationEvent(driver2, cancelledWithDriver, cancelPerms)).toBe(false);
    expect(canReceiveNotificationEvent(salesB, cancelledWithDriver, cancelPerms)).toBe(false);
  });
});
