import { OrderDelivery, OrderStatus, OrderType, PaymentStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const tx = {
    paymentIntent: { findFirst: vi.fn() },
    paymentAuditEvent: { create: vi.fn() },
    order: { updateMany: vi.fn() },
    orderStatusLog: { create: vi.fn() },
  };
  return {
    tx,
    transaction: vi.fn(),
    lockOrder: vi.fn(),
    authorize: vi.fn(),
    requireActor: vi.fn(),
    rotateIntent: vi.fn(),
    closeIntent: vi.fn(),
    prepare: vi.fn(),
    buildEvent: vi.fn(),
    publishOrder: vi.fn(),
    publishPayment: vi.fn(),
    revalidate: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({ authorizeBusinessAction: mocks.authorize }));
vi.mock("@/modules/notifications/events/orderLifecycleEvents", () => ({ buildOrderBasicInfoUpdatedEvent: mocks.buildEvent }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: mocks.prepare }));
vi.mock("@/shared/utils/sla", () => ({ calculateSlaDeadline: vi.fn() }));
vi.mock("./orderMutationConcurrency", () => ({
  hasOwn: (value: object | undefined, key: PropertyKey) => value !== undefined && Object.prototype.hasOwnProperty.call(value, key),
  lockOrderForMutation: mocks.lockOrder,
  resolveOrderMutationVersion: vi.fn(({ currentVersion }: { currentVersion: number }) => ({
    success: true,
    data: currentVersion,
  })),
}));
vi.mock("./mutationSupport", () => ({ publishCommittedOrderMutation: mocks.publishOrder }));
vi.mock("@/modules/payments/application/intentLifecycle", () => ({
  closeActivePaymentIntent: mocks.closeIntent,
  rotatePaymentIntent: mocks.rotateIntent,
}));
vi.mock("@/modules/payments/publicRealtime", () => ({
  publishCommittedPublicPaymentSignal: mocks.publishPayment,
}));

import { updateBasicInfoCommand } from "./updateBasicInfo";

const order = {
  id: 10,
  orderCode: "BH12345",
  customerName: "Khách hàng",
  orderType: OrderType.NORMAL4,
  orderDelivery: OrderDelivery.DELIVERY,
  salesNote: null,
  orderStatus: OrderStatus.CREATED,
  paymentStatus: PaymentStatus.NOT_CONFIRMED,
  totalAmount: BigInt(500_000),
  version: 4,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  slaDeadline: new Date("2026-01-02T00:00:00Z"),
  createdById: 2,
  deliveryPersonId: null,
};

describe("updateBasicInfoCommand optional amount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 7, name: "Quản trị viên" });
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.lockOrder.mockResolvedValue(order);
    mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 30 });
    mocks.buildEvent.mockReturnValue({});
    mocks.prepare.mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
  });

  it("cho phép xoá số tiền và đóng payment intent đang hoạt động", async () => {
    mocks.closeIntent.mockResolvedValue({ publicId: "intent-cu" });

    await expect(updateBasicInfoCommand({
      orderId: 10,
      totalAmount: null,
      version: 4,
      expected: { totalAmount: "500000" },
    })).resolves.toEqual({
      success: true,
      message: "Cập nhật thông tin đơn hàng thành công.",
      data: { unchanged: false, version: 5 },
    });

    expect(mocks.closeIntent).toHaveBeenCalledWith(mocks.tx, expect.objectContaining({
      orderId: 10,
      status: "CANCELLED",
      eventType: "INTENT_CANCELLED_AMOUNT_REMOVED",
    }));
    expect(mocks.rotateIntent).not.toHaveBeenCalled();
    expect(mocks.publishPayment).toHaveBeenCalledWith(expect.objectContaining({
      publicPaymentId: "intent-cu",
      publicStatus: "CANCELLED",
    }));
  });
});
