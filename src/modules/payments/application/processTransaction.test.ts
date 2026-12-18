import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    bankTransaction: { findUnique: vi.fn(), update: vi.fn() },
    paymentReviewCase: { findFirst: vi.fn(), create: vi.fn(), count: vi.fn() },
    paymentIntent: { findMany: vi.fn(), updateMany: vi.fn() },
    paymentAllocation: { count: vi.fn(), create: vi.fn() },
    paymentSettings: { findUnique: vi.fn() },
    paymentProviderRequest: { update: vi.fn(), updateMany: vi.fn() },
    order: { updateMany: vi.fn() },
    orderStatusLog: { create: vi.fn() },
    paymentAuditEvent: { create: vi.fn() },
  };
  return {
    tx,
    transaction: vi.fn(),
    readFlags: vi.fn(),
    prepareNotifications: vi.fn(),
    publishOrder: vi.fn(),
    publishPublic: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("../config", () => ({ readPaymentEnvironmentFlags: mocks.readFlags }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({
  prepareOrderNotifications: mocks.prepareNotifications,
}));
vi.mock("@/modules/orders/application/commands/mutationSupport", () => ({
  publishCommittedOrderMutation: mocks.publishOrder,
}));
vi.mock("../publicRealtime", () => ({ publishCommittedPublicPaymentSignal: mocks.publishPublic }));

import { processBankTransaction } from "./processTransaction";

const bankTransaction = {
  id: BigInt(30),
  provider: "SEPAY",
  providerPaymentId: "provider-30",
  providerOrderCode: null,
  paymentCode: "BH12345",
  status: "RECEIVED",
  direction: "IN",
  destinationAccount: "1017588888",
  amount: BigInt(500_000),
  allocations: [],
};

const candidate = {
  id: 20,
  publicId: "payment-public-id",
  provider: "SEPAY",
  status: "ACTIVE",
  accountNumberSnapshot: "1017588888",
  expectedAmount: BigInt(500_000),
  providerRequest: null,
  order: {
    id: 10,
    orderCode: "BH12345",
    orderStatus: "PREPARING",
    paymentStatus: "NOT_CONFIRMED",
    createdById: 2,
    deliveryPersonId: null,
    version: 8,
  },
};

describe("xử lý giao dịch cần duyệt thủ công", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
    mocks.tx.$queryRaw.mockResolvedValue([]);
    mocks.tx.bankTransaction.findUnique
      .mockResolvedValueOnce(bankTransaction)
      .mockResolvedValueOnce(bankTransaction);
    mocks.tx.paymentReviewCase.findFirst.mockResolvedValue(null);
    mocks.tx.paymentReviewCase.create.mockResolvedValue({ id: BigInt(40) });
    mocks.tx.paymentIntent.findMany.mockResolvedValue([candidate]);
    mocks.tx.paymentAllocation.count.mockResolvedValue(0);
    mocks.tx.paymentReviewCase.count.mockResolvedValue(0);
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 50 });
    mocks.prepareNotifications.mockResolvedValue({ recipients: [2], pushDeliveryIds: [] });
    mocks.readFlags.mockReturnValue({
      featureEnabled: true,
      webhookIngestEnabled: true,
      autoApprovalEnabled: true,
      shadowMode: false,
    });
  });

  it.each([
    ["tắt auto approval qua env", false, true, false, "AUTO_APPROVAL_DISABLED"],
    ["tắt auto approval trong DB", true, false, false, "AUTO_APPROVAL_DISABLED"],
    ["bật shadow mode", true, true, true, "SHADOW_MODE"],
  ] as const)("chuyển đơn sang chờ duyệt khi %s", async (
    _label,
    environmentEnabled,
    databaseEnabled,
    shadowMode,
    reason,
  ) => {
    mocks.tx.paymentSettings.findUnique.mockResolvedValue({
      autoApprovalEnabled: databaseEnabled,
      autoApprovalMaxAmount: BigInt(50_000_000),
    });
    mocks.readFlags.mockReturnValue({
      featureEnabled: true,
      webhookIngestEnabled: true,
      autoApprovalEnabled: environmentEnabled,
      shadowMode,
    });

    await expect(processBankTransaction(BigInt(30))).resolves.toEqual({ decision: reason });

    expect(mocks.tx.paymentReviewCase.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        bankTransactionId: BigInt(30),
        reason,
        paymentIntentId: 20,
        orderId: 10,
      }),
    });
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith({
      where: {
        id: 10,
        version: 8,
        paymentStatus: { in: ["NOT_CONFIRMED", "PAY_LATER", "DEBT"] },
      },
      data: { paymentStatus: "AWAIT_APPROVAL", version: { increment: 1 } },
    });
    expect(mocks.tx.paymentAuditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: "PAYMENT_REVIEW_REQUIRED",
        reason,
        paymentIntentId: 20,
        bankTransactionId: BigInt(30),
      }),
    });
    expect(mocks.tx.paymentAllocation.create).not.toHaveBeenCalled();
    expect(mocks.tx.paymentIntent.updateMany).not.toHaveBeenCalled();
    expect(mocks.publishOrder).toHaveBeenCalledWith(
      { id: 0, name: "Hệ thống thanh toán" },
      expect.objectContaining({ orderId: 10, version: 9, publicStatus: "AWAIT_APPROVAL" }),
    );
    expect(mocks.publishPublic).toHaveBeenCalledWith(expect.objectContaining({
      publicPaymentId: "payment-public-id",
      publicStatus: "AWAIT_APPROVAL",
    }));
  });

  it("không tự động duyệt lại review cũ sau khi feature flag thay đổi", async () => {
    mocks.tx.bankTransaction.findUnique.mockReset().mockResolvedValue(bankTransaction);
    mocks.tx.paymentReviewCase.findFirst.mockReset().mockResolvedValue({
      id: BigInt(40),
      reason: "AUTO_APPROVAL_DISABLED",
    });

    await expect(processBankTransaction(BigInt(30))).resolves.toEqual({
      decision: "AUTO_APPROVAL_DISABLED",
    });

    expect(mocks.tx.paymentIntent.findMany).not.toHaveBeenCalled();
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    expect(mocks.tx.paymentAllocation.create).not.toHaveBeenCalled();
    expect(mocks.publishOrder).not.toHaveBeenCalled();
    expect(mocks.publishPublic).not.toHaveBeenCalled();
  });
});
