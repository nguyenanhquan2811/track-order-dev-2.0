import type { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/infrastructure/db", () => ({ prisma: {} }));

import {
  createPaymentIntent,
  derivePayOsOrderCode,
  PaymentConfigurationError,
  rotatePaymentIntent,
} from "./intentLifecycle";

const mocks = {
  $queryRaw: vi.fn(),
  paymentSettings: { findUnique: vi.fn() },
  paymentIntent: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  paymentProviderRequest: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  paymentReviewCase: { findMany: vi.fn(), updateMany: vi.fn() },
  bankTransaction: { updateMany: vi.fn() },
  paymentAuditEvent: { create: vi.fn() },
};

const tx = mocks as unknown as Prisma.TransactionClient;
const account = {
  id: 4,
  provider: "PAYOS",
  bankBin: "970436",
  bankCode: "VCB",
  bankName: "Vietcombank",
  accountNumber: "1017588888",
  accountName: "CONG TY TEST",
  isActive: true,
  isDefault: true,
};

describe("payment intent lifecycle application service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.paymentSettings.findUnique.mockResolvedValue({ defaultBankAccount: account });
    mocks.$queryRaw.mockResolvedValue([]);
    mocks.paymentIntent.create.mockResolvedValue({ id: 11, status: "ACTIVE" });
    mocks.paymentProviderRequest.findUnique.mockResolvedValue(null);
    mocks.paymentReviewCase.findMany.mockResolvedValue([]);
    mocks.paymentAuditEvent.create.mockResolvedValue({ id: BigInt(1) });
  });

  it("derives a stable numeric payOS order code with an environment namespace", () => {
    expect(derivePayOsOrderCode(123, "42")).toBe(BigInt("42000000123"));
    expect(() => derivePayOsOrderCode(123, "invalid")).toThrow(PaymentConfigurationError);
  });

  it("snapshots the bank identity and serializes amount in audit metadata", async () => {
    await createPaymentIntent(tx, {
      orderId: 10,
      orderCode: "BH12345",
      amount: BigInt(50_000_000),
      actor: { id: 7, name: "Admin" },
      now: new Date("2026-08-28T00:00:00.000Z"),
    });

    expect(mocks.paymentIntent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: 10,
        expectedAmount: BigInt(50_000_000),
        paymentCode: "BH12345",
        bankBinSnapshot: "970436",
        accountNumberSnapshot: "1017588888",
        accountNameSnapshot: "CONG TY TEST",
      }),
    });
    expect(mocks.$queryRaw).toHaveBeenCalled();
    expect(mocks.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.paymentSettings.findUnique.mock.invocationCallOrder[0],
    );
    expect(mocks.paymentAuditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorType: "USER",
        metadata: expect.objectContaining({ amount: "50000000", accountNumber: "1017588888" }),
      }),
    });
    expect(mocks.paymentProviderRequest.create).toHaveBeenCalledWith({
      data: {
        paymentIntentId: 11,
        provider: "PAYOS",
        providerOrderCode: BigInt(11),
      },
    });
    const advisoryLockSql = (mocks.$queryRaw.mock.calls[0]?.[0] as TemplateStringsArray).join("?");
    expect(advisoryLockSql).toContain("pg_advisory_xact_lock");
    expect(advisoryLockSql).toContain("::text");
  });

  it("fails before creating an intent when no active default account exists", async () => {
    mocks.paymentSettings.findUnique.mockResolvedValue({ defaultBankAccount: { ...account, isActive: false } });
    await expect(createPaymentIntent(tx, {
      orderId: 10,
      orderCode: "BH12345",
      amount: BigInt(1),
      actor: { id: 7, name: "Admin" },
    })).rejects.toBeInstanceOf(PaymentConfigurationError);
    expect(mocks.paymentIntent.create).not.toHaveBeenCalled();
  });

  it("allows order creation without an intent when the database bypass is enabled", async () => {
    mocks.paymentSettings.findUnique.mockResolvedValue({
      allowOrderCreationWithoutPaymentAccount: true,
      defaultBankAccount: null,
    });
    await expect(createPaymentIntent(tx, {
      orderId: 10,
      orderCode: "BH12345",
      amount: BigInt(1),
      actor: { id: 7, name: "Admin" },
    }, { allowUnavailableForOrderCreation: true })).resolves.toBeNull();
    expect(mocks.paymentIntent.create).not.toHaveBeenCalled();
    expect(mocks.paymentAuditEvent.create).not.toHaveBeenCalled();
  });

  it("keeps other payment flows locked even when the order-creation bypass is enabled", async () => {
    mocks.paymentSettings.findUnique.mockResolvedValue({
      allowOrderCreationWithoutPaymentAccount: true,
      defaultBankAccount: null,
    });
    await expect(createPaymentIntent(tx, {
      orderId: 10,
      orderCode: "BH12345",
      amount: BigInt(1),
      actor: { id: 7, name: "Admin" },
    })).rejects.toBeInstanceOf(PaymentConfigurationError);
  });

  it("supersedes the old active intent before issuing the replacement", async () => {
    mocks.paymentIntent.findFirst.mockResolvedValue({ id: 9, status: "ACTIVE" });
    mocks.paymentIntent.update.mockResolvedValue({ id: 9, status: "SUPERSEDED" });
    mocks.paymentReviewCase.findMany.mockResolvedValue([{ bankTransactionId: BigInt(91) }]);
    await rotatePaymentIntent(tx, {
      orderId: 10,
      orderCode: "BH12345",
      amount: BigInt(60_000_000),
      actor: { id: 7, name: "Admin" },
      now: new Date("2026-08-28T01:00:00.000Z"),
    });
    expect(mocks.paymentIntent.update).toHaveBeenCalledWith({
      where: { id: 9 },
      data: expect.objectContaining({ status: "SUPERSEDED" }),
    });
    expect(mocks.paymentIntent.create).toHaveBeenCalledTimes(1);
    expect(mocks.paymentReviewCase.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: "IGNORED",
        resolution: "IGNORED",
        resolutionNote: "Yêu cầu thanh toán đã được thay thế.",
      }),
    }));
    expect(mocks.bankTransaction.updateMany).toHaveBeenCalled();
  });
});
