import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const sequence: string[] = [];
  const tx = {
    order: {
      findUnique: vi.fn(),
      count: vi.fn(),
      deleteMany: vi.fn(),
    },
    orderComplaint: { count: vi.fn() },
    orderStatusLog: {
      create: vi.fn(),
    },
    notificationEvent: { updateMany: vi.fn() },
    paymentAllocation: { count: vi.fn() },
    paymentEvidenceSubmission: { count: vi.fn() },
    paymentReviewCase: { count: vi.fn() },
    paymentAuditEvent: { count: vi.fn() },
    paymentEvidenceUploadTicket: { deleteMany: vi.fn() },
    paymentProviderRequest: { findMany: vi.fn(), deleteMany: vi.fn() },
    paymentIntent: { deleteMany: vi.fn() },
    deliveryPhoto: { findMany: vi.fn() },
  };
  return {
    sequence,
    tx,
    transaction: vi.fn(),
    lockOrder: vi.fn(),
    requireActor: vi.fn(),
    authorize: vi.fn(),
    prepare: vi.fn(),
    publish: vi.fn(),
    storageRemove: vi.fn(),
    loggerInfo: vi.fn(),
    loggerError: vi.fn(),
    revalidatePath: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/infrastructure/logger", () => ({
  logger: { info: mocks.loggerInfo, error: mocks.loggerError },
}));
vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("./orderMutationConcurrency", () => ({ lockOrderForMutation: mocks.lockOrder }));
vi.mock("@/modules/authz/policies/orderCommands", () => ({ authorizeOrderCommand: mocks.authorize }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({
  prepareOrderNotifications: mocks.prepare,
}));
vi.mock("@/modules/orders/application/commands/mutationSupport", () => ({
  publishCommittedOrderMutation: mocks.publish,
}));
vi.mock("@/lib/supabaseServer", () => ({
  supabaseAdmin: {
    storage: {
      from: () => ({ remove: mocks.storageRemove }),
    },
  },
}));

import { deleteOrderCommand } from "./deleteOrder";

const actor = {
  id: 7,
  name: "Admin",
  phone: "",
  roleId: 1,
  roleSlug: "admin",
  permissions: ["order:delete", "order:view:entire"],
  isActive: true,
};

const order = {
  id: 10,
  orderCode: "BH00010",
  createdById: 2,
  deliveryPersonId: null,
  orderStatus: OrderStatus.CREATED,
  paymentStatus: PaymentStatus.NOT_CONFIRMED,
  totalAmount: BigInt(1_500_000),
  version: 3,
  photos: [
    { filePath: "orders/10/photo-a.jpg" },
    { filePath: "https://example.supabase.co/storage/v1/object/sign/photos/orders%2F10%2Fphoto-b.jpg?token=x" },
  ],
};

describe("hard delete order command", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sequence.length = 0;
    mocks.requireActor.mockResolvedValue(actor);
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.lockOrder.mockResolvedValue(order);
    mocks.tx.deliveryPhoto.findMany.mockResolvedValue(order.photos);
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 50 });
    mocks.tx.notificationEvent.updateMany.mockImplementation(async () => {
      mocks.sequence.push("detach-notification-log");
      return { count: 1 };
    });
    mocks.tx.order.count.mockResolvedValue(0);
    mocks.tx.orderComplaint.count.mockResolvedValue(0);
    mocks.tx.paymentAllocation.count.mockResolvedValue(0);
    mocks.tx.paymentEvidenceSubmission.count.mockResolvedValue(0);
    mocks.tx.paymentReviewCase.count.mockResolvedValue(0);
    mocks.tx.paymentAuditEvent.count.mockResolvedValue(0);
    mocks.tx.paymentEvidenceUploadTicket.deleteMany.mockResolvedValue({ count: 0 });
    mocks.tx.paymentProviderRequest.findMany.mockResolvedValue([]);
    mocks.tx.paymentProviderRequest.deleteMany.mockResolvedValue({ count: 0 });
    mocks.tx.paymentIntent.deleteMany.mockResolvedValue({ count: 1 });
    mocks.prepare.mockImplementation(async () => {
      mocks.sequence.push("snapshot");
      return { recipients: [], pushDeliveryIds: [90] };
    });
    mocks.tx.order.deleteMany.mockImplementation(async () => {
      mocks.sequence.push("delete");
      return { count: 1 };
    });
    mocks.transaction.mockImplementation(async (callback) => {
      const result = await callback(mocks.tx);
      mocks.sequence.push("commit");
      return result;
    });
    mocks.storageRemove.mockImplementation(async () => {
      mocks.sequence.push("storage");
      return { error: null };
    });
    mocks.publish.mockImplementation(() => {
      mocks.sequence.push("publish");
    });
  });

  it("commits the physical delete and storage cleanup before publishing notifications", async () => {
    await expect(deleteOrderCommand({ orderId: 10, version: 3 })).resolves.toEqual({
      success: true,
      message: "Xóa đơn hàng thành công.",
      data: { orderCode: "BH00010" },
    });

    expect(mocks.sequence).toEqual([
      "snapshot",
      "detach-notification-log",
      "delete",
      "commit",
      "storage",
      "publish",
    ]);
    expect(mocks.tx.notificationEvent.updateMany).toHaveBeenCalledWith({
      where: { orderId: 10 },
      data: { logId: null },
    });
    expect(mocks.tx.order.deleteMany).toHaveBeenCalledWith({ where: { id: 10, version: 3 } });
    expect(mocks.storageRemove).toHaveBeenCalledWith([
      "orders/10/photo-a.jpg",
      "orders/10/photo-b.jpg",
    ]);
    expect(mocks.publish).toHaveBeenCalledWith(actor, expect.objectContaining({
      orderId: 10,
      orderCode: "BH00010",
      typeNotification: TypeNotification.DELETE_ORDER,
      logId: undefined,
      pushDeliveryIds: [90],
    }));
  });

  it("rolls back snapshot work and never publishes when the version changed", async () => {
    mocks.lockOrder.mockResolvedValue({ ...order, version: 4 });

    await expect(deleteOrderCommand({ orderId: 10, version: 3 })).resolves.toMatchObject({
      success: false,
      error: { code: "VERSION_CONFLICT" },
    });

    expect(mocks.storageRemove).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(mocks.sequence).toEqual(["commit"]);
  });

  it("refuses hard delete once financial activity exists", async () => {
    mocks.tx.paymentAllocation.count.mockResolvedValue(1);

    await expect(deleteOrderCommand({ orderId: 10, version: 3 })).resolves.toMatchObject({
      success: false,
      error: { code: "FINANCIAL_ACTIVITY_PREVENTS_DELETE" },
    });

    expect(mocks.tx.paymentIntent.deleteMany).not.toHaveBeenCalled();
    expect(mocks.tx.order.deleteMany).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("allows deletion when totalAmount is present without financial activity", async () => {
    await expect(deleteOrderCommand({ orderId: 10, version: 3 })).resolves.toEqual({
      success: true,
      message: "Xóa đơn hàng thành công.",
      data: { orderCode: "BH00010" },
    });

    expect(order.totalAmount).toBe(BigInt(1_500_000));
    expect(mocks.tx.order.deleteMany).toHaveBeenCalledWith({ where: { id: 10, version: 3 } });
  });

  it("waits for the remote payOS request to be cancelled before hard delete", async () => {
    mocks.tx.paymentProviderRequest.findMany.mockResolvedValue([{ id: BigInt(1), status: "CANCEL_PENDING" }]);

    await expect(deleteOrderCommand({ orderId: 10, version: 3 })).resolves.toMatchObject({
      success: false,
      error: { code: "PROVIDER_CANCELLATION_PREVENTS_DELETE" },
    });

    expect(mocks.tx.paymentProviderRequest.deleteMany).not.toHaveBeenCalled();
    expect(mocks.tx.paymentIntent.deleteMany).not.toHaveBeenCalled();
    expect(mocks.tx.order.deleteMany).not.toHaveBeenCalled();
  });

  it("removes a cancelled provider request before deleting its payment intent", async () => {
    mocks.tx.paymentProviderRequest.findMany.mockResolvedValue([{ id: BigInt(1), status: "CANCELLED" }]);

    await deleteOrderCommand({ orderId: 10, version: 3 });

    expect(mocks.tx.paymentProviderRequest.deleteMany).toHaveBeenCalledBefore(
      mocks.tx.paymentIntent.deleteMany,
    );
  });
});
