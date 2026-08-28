import "server-only";

import type { PaymentIntent, PaymentIntentStatus, Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { readActivePaymentProvider } from "../config";

export class PaymentConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentConfigurationError";
  }
}

interface PaymentUserActor {
  id: number;
  name: string;
}

interface CreatePaymentIntentInput {
  orderId: number;
  orderCode: string;
  amount: bigint;
  actor: PaymentUserActor;
  now?: Date;
  eventType?: "INTENT_CREATED" | "INTENT_ROTATED" | "INTENT_REACTIVATED";
}

export function derivePayOsOrderCode(
  paymentIntentId: number,
  prefix = process.env.PAYOS_ORDER_CODE_PREFIX ?? "0",
): bigint {
  if (!/^[0-9]{1,6}$/.test(prefix)) {
    throw new PaymentConfigurationError("PAYOS_ORDER_CODE_PREFIX phải gồm tối đa 6 chữ số.");
  }
  const value = BigInt(prefix) * BigInt(1_000_000_000) + BigInt(paymentIntentId);
  if (value <= BigInt(0) || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PaymentConfigurationError("Mã yêu cầu payOS vượt giới hạn an toàn.");
  }
  return value;
}

async function getDefaultAccount(
  tx: Prisma.TransactionClient,
  allowUnavailableForOrderCreation = false,
) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('payment-settings-default-account'))::text`;
  const settings = await tx.paymentSettings.findUnique({
    where: { id: 1 },
    include: { defaultBankAccount: true },
  });
  const account = settings?.defaultBankAccount;
  if (!account?.isActive || !account.isDefault) {
    if (allowUnavailableForOrderCreation && settings?.allowOrderCreationWithoutPaymentAccount) {
      return null;
    }
    throw new PaymentConfigurationError("Chưa cấu hình tài khoản ngân hàng mặc định đang hoạt động.");
  }
  if (account.provider !== readActivePaymentProvider()) {
    if (allowUnavailableForOrderCreation && settings?.allowOrderCreationWithoutPaymentAccount) {
      return null;
    }
    throw new PaymentConfigurationError("Tài khoản mặc định không thuộc nhà cung cấp thanh toán đang hoạt động.");
  }
  return account;
}

export async function hasActiveDefaultBankAccount(tx: Prisma.TransactionClient): Promise<boolean> {
  try {
    await getDefaultAccount(tx);
    return true;
  } catch (error) {
    if (error instanceof PaymentConfigurationError) return false;
    throw error;
  }
}

export async function createPaymentIntent(
  tx: Prisma.TransactionClient,
  input: CreatePaymentIntentInput,
): Promise<PaymentIntent>;
export async function createPaymentIntent(
  tx: Prisma.TransactionClient,
  input: CreatePaymentIntentInput,
  options: { allowUnavailableForOrderCreation: true },
): Promise<PaymentIntent | null>;
export async function createPaymentIntent(
  tx: Prisma.TransactionClient,
  { orderId, orderCode, amount, actor, now = new Date(), eventType = "INTENT_CREATED" }: CreatePaymentIntentInput,
  options?: { allowUnavailableForOrderCreation?: boolean },
) {
  const account = await getDefaultAccount(tx, options?.allowUnavailableForOrderCreation);
  if (!account) return null;
  const intent = await tx.paymentIntent.create({
    data: {
      orderId,
      bankAccountId: account.id,
      expectedAmount: amount,
      paymentCode: orderCode,
      provider: account.provider,
      bankBinSnapshot: account.bankBin,
      bankCodeSnapshot: account.bankCode,
      bankNameSnapshot: account.bankName,
      accountNumberSnapshot: account.accountNumber,
      accountNameSnapshot: account.accountName,
      createdAt: now,
    },
  });
  if (account.provider === "PAYOS") {
    await tx.paymentProviderRequest.create({
      data: {
        paymentIntentId: intent.id,
        provider: "PAYOS",
        providerOrderCode: derivePayOsOrderCode(intent.id),
      },
    });
  }
  await tx.paymentAuditEvent.create({
    data: {
      eventType,
      orderId,
      paymentIntentId: intent.id,
      actorType: "USER",
      actorId: actor.id,
      actorDisplay: actor.name,
      decisionSource: "SYSTEM",
      metadata: {
        orderCode,
        amount: amount.toString(),
        currency: "VND",
        bankBin: account.bankBin,
        bankCode: account.bankCode,
        bankName: account.bankName,
        accountNumber: account.accountNumber,
        accountName: account.accountName,
      },
      createdAt: now,
    },
  });
  return intent;
}

interface CloseIntentInput {
  orderId: number;
  status: Exclude<PaymentIntentStatus, "ACTIVE">;
  actor: PaymentUserActor;
  now?: Date;
  eventType?: string;
  metadata?: Prisma.InputJsonObject;
}

export async function closeActivePaymentIntent(
  tx: Prisma.TransactionClient,
  { orderId, status, actor, now = new Date(), eventType, metadata = {} }: CloseIntentInput,
) {
  const active = await tx.paymentIntent.findFirst({ where: { orderId, status: "ACTIVE" } });
  if (!active) return null;
  const closed = await tx.paymentIntent.update({
    where: { id: active.id },
    data: {
      status,
      closedAt: now,
      ...(status === "PAID" ? { paidAt: now } : {}),
    },
  });
  const providerRequest = await tx.paymentProviderRequest.findUnique({
    where: { paymentIntentId: active.id },
    select: { id: true, status: true, lockedAt: true },
  });
  if (providerRequest && !["CANCELLED", "COMPLETED"].includes(providerRequest.status)) {
    const createMayBeInFlight = providerRequest.status === "PROVISIONING";
    await tx.paymentProviderRequest.update({
      where: { id: providerRequest.id },
      data: {
        status: "CANCEL_PENDING",
        nextAttemptAt: createMayBeInFlight
          ? new Date(now.getTime() + 5 * 60_000)
          : now,
        lockedAt: createMayBeInFlight ? providerRequest.lockedAt : null,
        lastError: null,
      },
    });
  }
  const openReviews = await tx.paymentReviewCase.findMany({
    where: { paymentIntentId: active.id, status: "OPEN" },
    select: { bankTransactionId: true },
  });
  if (openReviews.length > 0) {
    await tx.paymentReviewCase.updateMany({
      where: { paymentIntentId: active.id, status: "OPEN" },
      data: {
        status: status === "PAID" ? "RESOLVED" : "IGNORED",
        resolution: status === "PAID" ? "APPROVED" : "IGNORED",
        resolutionNote: status === "PAID"
          ? "Yêu cầu thanh toán đã được xác nhận."
          : status === "SUPERSEDED"
            ? "Yêu cầu thanh toán đã được thay thế."
            : "Yêu cầu thanh toán đã đóng.",
        resolvedById: actor.id,
        resolvedAt: now,
      },
    });
    if (status !== "PAID") {
      await tx.bankTransaction.updateMany({
        where: {
          id: { in: openReviews.map((review) => review.bankTransactionId) },
          allocations: { none: { releasedAt: null } },
          reviewCases: { none: { status: "OPEN" } },
        },
        data: { status: "IGNORED" },
      });
    }
  }
  await tx.paymentAuditEvent.create({
    data: {
      eventType: eventType ?? `INTENT_${status}`,
      orderId,
      paymentIntentId: active.id,
      actorType: "USER",
      actorId: actor.id,
      actorDisplay: actor.name,
      decisionSource: "SYSTEM",
      metadata: { previousStatus: "ACTIVE", nextStatus: status, ...metadata },
      createdAt: now,
    },
  });
  return closed;
}

export async function rotatePaymentIntent(
  tx: Prisma.TransactionClient,
  input: Omit<CreatePaymentIntentInput, "eventType">,
) {
  await closeActivePaymentIntent(tx, {
    orderId: input.orderId,
    status: "SUPERSEDED",
    actor: input.actor,
    now: input.now,
    eventType: "INTENT_SUPERSEDED_AMOUNT_CHANGED",
    metadata: { replacementAmount: input.amount.toString() },
  });
  return createPaymentIntent(tx, { ...input, eventType: "INTENT_ROTATED" });
}

export async function getPaymentCreationReadiness(): Promise<{
  hasDefaultBankAccount: boolean;
  allowOrderCreationWithoutPaymentAccount: boolean;
}> {
  const settings = await prisma.paymentSettings.findUnique({
    where: { id: 1 },
    include: { defaultBankAccount: { select: { isActive: true, isDefault: true } } },
  });

  console.log(" *** *** settings getPaymentCreationReadiness", settings);

  return {
    hasDefaultBankAccount: Boolean(settings?.defaultBankAccount?.isActive && settings.defaultBankAccount.isDefault),
    allowOrderCreationWithoutPaymentAccount: settings?.allowOrderCreationWithoutPaymentAccount ?? false,
  };
}
