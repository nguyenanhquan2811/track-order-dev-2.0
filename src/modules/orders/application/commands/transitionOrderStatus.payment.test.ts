import { OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const tx = {
    paymentIntent: { findFirst: vi.fn() },
    order: { updateMany: vi.fn() },
    orderStatusLog: { create: vi.fn() },
    trackingToken: { updateMany: vi.fn() },
  };
  return {
    tx,
    transaction: vi.fn(),
    lockOrder: vi.fn(),
    authorize: vi.fn(),
    requireActor: vi.fn(),
    createIntent: vi.fn(),
    closeIntent: vi.fn(),
    prepare: vi.fn(),
    deriveEvents: vi.fn(),
    publishOrder: vi.fn(),
    publishPayment: vi.fn(),
    revalidate: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("@/modules/authz/policies/orderCommands", () => ({ authorizeOrderStatusTransition: mocks.authorize }));
vi.mock("@/modules/notifications/events/orderEvents", () => ({ deriveOrderNotificationEvents: mocks.deriveEvents }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: mocks.prepare }));
vi.mock("./orderMutationConcurrency", () => ({
  lockOrderForMutation: mocks.lockOrder,
  resolveOrderMutationVersion: vi.fn(({ currentVersion }: { currentVersion: number }) => currentVersion),
}));
vi.mock("./mutationSupport", () => ({ publishCommittedOrderMutation: mocks.publishOrder }));
vi.mock("@/modules/payments/application/intentLifecycle", () => ({
  closeActivePaymentIntent: mocks.closeIntent,
  createPaymentIntent: mocks.createIntent,
  PaymentConfigurationError: class PaymentConfigurationError extends Error {},
}));
vi.mock("@/modules/payments/publicRealtime", () => ({
  publishCommittedPublicPaymentSignal: mocks.publishPayment,
}));

import { transitionOrderStatusCommand } from "./transitionOrderStatus";

const order = {
  id: 10,
  orderCode: "BH12345",
  orderStatus: OrderStatus.CANCELLED,
  paymentStatus: PaymentStatus.AWAIT_APPROVAL,
  orderDelivery: OrderDelivery.DELIVERY,
  totalAmount: BigInt(500_000),
  version: 4,
  createdById: 2,
  deliveryPersonId: null,
  deliveredAt: null,
};

describe("mở lại đơn đã hủy có thanh toán chuyển khoản", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 7, name: "Quản trị viên" });
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.lockOrder.mockResolvedValue(order);
    mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
    mocks.tx.paymentIntent.findFirst.mockResolvedValue({ publicId: "intent-cu" });
    mocks.createIntent.mockResolvedValue({ publicId: "intent-moi" });
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 30 });
    mocks.deriveEvents.mockReturnValue([]);
    mocks.prepare.mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
  });

  it("tạo intent mới, đặt lại trạng thái và báo realtime cho topic cũ lẫn mới", async () => {
    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
      expectedOrderStatus: OrderStatus.CANCELLED,
    })).resolves.toEqual({ success: true, version: 5 });

    expect(mocks.createIntent).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        orderId: 10,
        amount: BigInt(500_000),
        eventType: "INTENT_REACTIVATED",
      }),
      { allowUnavailableForOrderCreation: true },
    );
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderStatus: OrderStatus.CREATED,
        paymentStatus: PaymentStatus.NOT_CONFIRMED,
      }),
    }));
    expect(mocks.publishPayment).toHaveBeenCalledTimes(2);
    expect(mocks.publishPayment).toHaveBeenCalledWith(expect.objectContaining({ publicPaymentId: "intent-cu" }));
    expect(mocks.publishPayment).toHaveBeenCalledWith(expect.objectContaining({ publicPaymentId: "intent-moi" }));
  });

  it("vẫn mở lại đơn nhưng không tạo intent khi công tắc cho phép bỏ qua tài khoản", async () => {
    mocks.createIntent.mockResolvedValue(null);

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
      expectedOrderStatus: OrderStatus.CANCELLED,
    })).resolves.toEqual({ success: true, version: 5 });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderStatus: OrderStatus.CREATED,
        paymentStatus: PaymentStatus.NOT_CONFIRMED,
      }),
    }));
    expect(mocks.publishPayment).not.toHaveBeenCalled();
  });
});
