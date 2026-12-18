import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrderDelivery, OrderStatus, OrderType, PaymentStatus } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  hasPermission: vi.fn(),
  authorize: vi.fn(),
  prepareNotifications: vi.fn(),
  deriveEvents: vi.fn(),
  publish: vi.fn(),
  tx: {
    $queryRaw: vi.fn(),
    order: { findUnique: vi.fn(), updateMany: vi.fn() },
    user: { findFirst: vi.fn() },
    orderStatusLog: { create: vi.fn() },
  },
}));

vi.mock("@/infrastructure/db", () => ({
  prisma: { $transaction: (callback: (tx: typeof mocks.tx) => unknown) => callback(mocks.tx) },
}));
vi.mock("@/modules/authz", () => ({
  requireActor: mocks.requireActor,
  hasPermission: mocks.hasPermission,
}));
vi.mock("@/modules/authz/policies/orderCommands", () => ({
  authorizeOrderCommand: mocks.authorize,
  authorizeOrderDeliveryInfoPatch: mocks.authorize,
}));
vi.mock("@/modules/notifications/events/orderEvents", () => ({
  deriveOrderNotificationEvents: mocks.deriveEvents,
}));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({
  prepareOrderNotifications: mocks.prepareNotifications,
}));
vi.mock("./mutationSupport", () => ({
  publishCommittedOrderMutation: mocks.publish,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { updateDeliveryFromPanelCommand } from "./updateDeliveryFromPanel";

const order = {
  id: 1,
  orderCode: "BH1",
  customerName: "Khách hàng",
  orderType: OrderType.NORMAL4,
  orderDelivery: OrderDelivery.DELIVERY,
  salesNote: null,
  orderStatus: OrderStatus.PREPARING,
  paymentStatus: PaymentStatus.NOT_CONFIRMED,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  slaDeadline: new Date("2026-01-02T00:00:00Z"),
  createdById: 10,
  deliveryAddress: "Địa chỉ cũ",
  vehicleInfo: "Xe mới từ user khác",
  dispatchNote: null,
  deliveryPersonId: 20,
  version: 5,
  deliveredAt: null,
};

describe("updateDeliveryFromPanelCommand", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 10, name: "Tester", isActive: true, roleSlug: "coordinator", permissions: ["order:update:infor", "order:update:delivery"] });
    mocks.hasPermission.mockReturnValue(true);
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.tx.$queryRaw.mockResolvedValue([{ id: 1 }]);
    mocks.tx.order.findUnique.mockResolvedValue(order);
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 99 });
    mocks.deriveEvents.mockReturnValue([]);
    mocks.prepareNotifications.mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
  });

  it("rebases an unrelated version change and only writes the dirty field", async () => {
    await expect(updateDeliveryFromPanelCommand({
      orderId: 1,
      version: 4,
      deliveryAddress: "Địa chỉ người dùng nhập",
      expected: { deliveryAddress: "Địa chỉ cũ" },
    })).resolves.toMatchObject({ success: true, data: { version: 6 } });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 1, version: 5 },
      data: {
        deliveryAddress: "Địa chỉ người dùng nhập",
        version: { increment: 1 },
      },
    });
  });

  it("does not overwrite when the same dirty field changed again", async () => {
    await expect(updateDeliveryFromPanelCommand({
      orderId: 1,
      version: 4,
      deliveryAddress: "Địa chỉ người dùng nhập",
      expected: { deliveryAddress: "Snapshot đã cũ" },
    })).resolves.toMatchObject({
      success: false,
      error: { code: "VERSION_CONFLICT" },
    });

    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("supports dashboard dispatch without rebase and leaves PREPARED unchanged", async () => {
    mocks.tx.order.findUnique.mockResolvedValue({ ...order, orderStatus: OrderStatus.PREPARED });
    mocks.tx.user.findFirst.mockResolvedValue({ id: 30 });
    const assign = { orderId: 1, deliveryPersonId: 30 };
    await expect(updateDeliveryFromPanelCommand({ ...assign, version: 4 })).resolves.toMatchObject({
      success: false, error: { code: "VERSION_CONFLICT" },
    });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    await expect(updateDeliveryFromPanelCommand({ ...assign, version: 5 })).resolves.toMatchObject({ success: true });
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 1, version: 5 }, data: { deliveryPersonId: 30, version: { increment: 1 } },
    });
    expect(mocks.tx.orderStatusLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ changedById: 10, fromStatus: "PREPARED", toStatus: "PREPARED", oldDeliveryPersonId: 20, newDeliveryPersonId: 30 }),
    }));
  });

  it("only writes vehicle information when that is the dirty field", async () => {
    await expect(updateDeliveryFromPanelCommand({
      orderId: 1,
      version: 5,
      vehicleInfo: "51A-12345 / xe tải",
      expected: { vehicleInfo: "Xe mới từ user khác" },
    })).resolves.toMatchObject({ success: true, data: { version: 6 } });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 1, version: 5 },
      data: {
        vehicleInfo: "51A-12345 / xe tải",
        version: { increment: 1 },
      },
    });
  });
});
