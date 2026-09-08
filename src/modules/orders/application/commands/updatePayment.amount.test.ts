import { OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const tx = {
    deliveryPhoto: { findFirst: vi.fn() },
    paymentIntent: { findFirst: vi.fn() },
    order: { updateMany: vi.fn() },
    orderStatusLog: { create: vi.fn() },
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
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({ authorizeBusinessAction: mocks.authorize }));
vi.mock("@/modules/notifications/events/orderEvents", () => ({ deriveOrderNotificationEvents: mocks.deriveEvents }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: mocks.prepare }));
vi.mock("./orderMutationConcurrency", () => ({
  lockOrderForMutation: mocks.lockOrder,
  resolveOrderMutationVersion: vi.fn(({ currentVersion }: { currentVersion: number }) => ({
    success: true,
    data: currentVersion,
  })),
}));
vi.mock("./mutationSupport", () => ({ publishCommittedOrderMutation: mocks.publishOrder }));
vi.mock("@/modules/payments/application/intentLifecycle", () => ({
  closeActivePaymentIntent: mocks.closeIntent,
  createPaymentIntent: mocks.createIntent,
}));
vi.mock("@/modules/payments/publicRealtime", () => ({
  publishCommittedPublicPaymentSignal: mocks.publishPayment,
}));

import { updatePaymentCommand } from "./updatePayment";

describe("updatePaymentCommand optional amount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 7, name: "Quản trị viên" });
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.lockOrder.mockResolvedValue({
      id: 10,
      orderCode: "BH12345",
      orderStatus: OrderStatus.CREATED,
      paymentStatus: PaymentStatus.CASH,
      orderDelivery: OrderDelivery.DELIVERY,
      totalAmount: null,
      version: 4,
      createdById: 2,
      deliveryPersonId: null,
    });
    mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 30 });
    mocks.deriveEvents.mockReturnValue([]);
    mocks.prepare.mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
  });

  it("cho phép đổi từ tiền mặt sang chuyển khoản khi chưa nhập số tiền", async () => {
    await expect(updatePaymentCommand({
      orderId: 10,
      toPayment: PaymentStatus.NOT_CONFIRMED,
      version: 4,
      expectedPaymentStatus: PaymentStatus.CASH,
    })).resolves.toEqual({
      success: true,
      message: "Cập nhật thanh toán thành công.",
      data: { unchanged: false, version: 5 },
    });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { paymentStatus: PaymentStatus.NOT_CONFIRMED, version: { increment: 1 } },
    }));
    expect(mocks.createIntent).not.toHaveBeenCalled();
    expect(mocks.publishPayment).not.toHaveBeenCalled();
  });
});
