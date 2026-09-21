import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requestFind: vi.fn(),
  requestUpdate: vi.fn(),
  intentFind: vi.fn(),
  currentRequestFind: vi.fn(),
  queryRaw: vi.fn(),
  transaction: vi.fn(),
  requireActor: vi.fn(),
}));

vi.mock("@/infrastructure/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    paymentProviderRequest: {
      findUnique: mocks.requestFind,
      update: mocks.requestUpdate,
    },
    paymentIntent: { findUnique: mocks.intentFind },
  },
}));
vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));

import { processPaymentProviderRequest, retryPaymentProviderRequest } from "./providerRequests";

const request = {
  id: BigInt(1),
  paymentIntentId: 11,
  provider: "PAYOS" as const,
  providerOrderCode: BigInt(42),
  providerPaymentId: null,
  status: "PROVISIONING" as const,
  attemptCount: 0,
  paymentIntent: {
    id: 11,
    status: "ACTIVE" as const,
    expectedAmount: BigInt(500000),
    paymentCode: "BH12345",
    bankBinSnapshot: "970436",
    accountNumberSnapshot: "1017588888",
  },
};

const response = {
  bin: "970436",
  accountNumber: "1017588888",
  accountName: "CONG TY TEST",
  amount: 500000,
  description: "BH12345",
  orderCode: 42,
  currency: "VND" as const,
  paymentLinkId: "124c33293c434a85be5b7f8761a27a07",
  status: "PENDING" as const,
  checkoutUrl: "https://pay.payos.vn/web/124c33293c434a85be5b7f8761a27a07",
  qrCode: "0002010102123857",
};

describe("payOS provider request lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestFind.mockResolvedValue(request);
    mocks.intentFind.mockResolvedValue({ status: "ACTIVE" });
    mocks.currentRequestFind.mockResolvedValue({ status: "PROVISIONING" });
    mocks.requestUpdate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (callback) => callback({
      $queryRaw: mocks.queryRaw,
      paymentIntent: { findUnique: mocks.intentFind },
      paymentProviderRequest: {
        findUnique: mocks.currentRequestFind,
        update: mocks.requestUpdate,
      },
    }));
    mocks.requireActor.mockResolvedValue({ id: 7, isActive: true, roleSlug: "sales", permissions: ["payment:update"] });
  });

  it("denies retry when the payment intent order is outside the actor scope", async () => {
    mocks.requestFind.mockResolvedValue({
      id: BigInt(1), providerPaymentId: null,
      paymentIntent: { status: "ACTIVE", order: { createdById: 99, deliveryPersonId: 88 } },
    });
    await expect(retryPaymentProviderRequest(11)).rejects.toThrow("không có quyền");
    expect(mocks.requestUpdate).not.toHaveBeenCalled();
  });

  it("allows retry for an order created by the actor", async () => {
    mocks.requestFind.mockResolvedValue({
      id: BigInt(1), providerPaymentId: null,
      paymentIntent: { status: "ACTIVE", order: { createdById: 7, deliveryPersonId: null } },
    });
    await expect(retryPaymentProviderRequest(11)).resolves.toEqual({ success: true });
  });

  it("persists the exact payOS QR and destination only after validating the response", async () => {
    const gateway = {
      createPaymentRequest: vi.fn().mockResolvedValue(response),
      getPaymentRequest: vi.fn(),
      cancelPaymentRequest: vi.fn(),
      verifyWebhook: vi.fn(),
    };
    await expect(processPaymentProviderRequest(BigInt(1), {
      gateway,
      redirectUrls: { returnUrl: "https://app.test/", cancelUrl: "https://app.test/" },
    })).resolves.toEqual({ status: "READY" });
    expect(gateway.createPaymentRequest).toHaveBeenCalledWith(expect.objectContaining({
      orderCode: 42,
      amount: 500000,
      description: "BH12345",
    }));
    expect(mocks.requestUpdate).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: BigInt(1) },
      data: expect.objectContaining({
        status: "READY",
        providerPaymentId: response.paymentLinkId,
        qrPayload: response.qrCode,
        destinationAccount: response.accountNumber,
      }),
    });
  });

  it("fails closed when payOS returns a different destination account", async () => {
    const gateway = {
      createPaymentRequest: vi.fn().mockResolvedValue({ ...response, accountNumber: "9999999999" }),
      getPaymentRequest: vi.fn(),
      cancelPaymentRequest: vi.fn(),
      verifyWebhook: vi.fn(),
    };
    await expect(processPaymentProviderRequest(BigInt(1), {
      gateway,
      redirectUrls: { returnUrl: "https://app.test/", cancelUrl: "https://app.test/" },
    })).resolves.toEqual({ status: "RETRY" });
    expect(mocks.requestUpdate).toHaveBeenLastCalledWith({
      select: { id: true },
      where: { id: BigInt(1) },
      data: expect.objectContaining({ status: "FAILED", attemptCount: 1 }),
    });
  });

  it("does not revive a provider request after its intent was closed during creation", async () => {
    mocks.intentFind.mockResolvedValue({ status: "CANCELLED" });

    const gateway = {
      createPaymentRequest: vi.fn().mockResolvedValue(response),
      getPaymentRequest: vi.fn(),
      cancelPaymentRequest: vi.fn(),
      verifyWebhook: vi.fn(),
    };

    await expect(processPaymentProviderRequest(BigInt(1), {
      gateway,
      redirectUrls: { returnUrl: "https://app.test/", cancelUrl: "https://app.test/" },
    })).resolves.toEqual({ status: "CANCEL_PENDING" });
    expect(mocks.requestUpdate).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: BigInt(1) },
      data: expect.objectContaining({
        status: "CANCEL_PENDING",
        providerPaymentId: response.paymentLinkId,
      }),
    });
  });

  it("verifies the remote cancellation state before closing an old QR", async () => {
    mocks.requestFind.mockResolvedValue({
      ...request,
      status: "CANCEL_PENDING",
      providerPaymentId: response.paymentLinkId,
    });
    const gateway = {
      createPaymentRequest: vi.fn(),
      getPaymentRequest: vi.fn(),
      cancelPaymentRequest: vi.fn().mockResolvedValue({
        id: response.paymentLinkId,
        orderCode: 42,
        amount: 500000,
        amountPaid: 0,
        amountRemaining: 500000,
        status: "CANCELLED",
        createdAt: new Date().toISOString(),
        transactions: [],
        cancellationReason: "Đơn đã đổi",
        canceledAt: new Date().toISOString(),
      }),
      verifyWebhook: vi.fn(),
    };

    await expect(processPaymentProviderRequest(BigInt(1), { gateway }))
      .resolves.toEqual({ status: "CANCELLED" });
    expect(mocks.requestUpdate).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: BigInt(1) },
      data: expect.objectContaining({ status: "CANCELLED", providerStatus: "CANCELLED" }),
    });
  });
});
