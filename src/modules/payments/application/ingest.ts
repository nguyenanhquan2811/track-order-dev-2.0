import "server-only";

import { Prisma, type PaymentProvider, type PaymentReviewReason } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import type { CanonicalProviderTransaction } from "../providers/types";
import { normalizeSepayWebhook } from "../providers/sepay/normalize";
import { sepayWebhookV1Schema } from "../providers/sepay/schema";
import { processBankTransaction } from "./processTransaction";
import {
  isPayOsWebhookRegistrationProbe,
  normalizePayOsWebhook,
} from "../providers/payos/normalize";
import { payOsWebhookSchema } from "../providers/payos/schema";

interface PersistWebhookInput {
  provider?: PaymentProvider;
  rawBody: string;
  deliveryFingerprint: string;
  providerTimestamp: Date;
  safeHeaders: Record<string, string>;
}

export async function persistVerifiedProviderWebhook(input: PersistWebhookInput) {
  return prisma.webhookInbox.upsert({
    where: { deliveryFingerprint: input.deliveryFingerprint },
    update: {},
    create: {
      provider: input.provider ?? "SEPAY",
      deliveryFingerprint: input.deliveryFingerprint,
      rawBody: input.rawBody,
      safeHeaders: input.safeHeaders,
      providerTimestamp: input.providerTimestamp,
    },
    select: { id: true, status: true },
  });
}

export async function persistVerifiedSepayWebhook(input: PersistWebhookInput) {
  return persistVerifiedProviderWebhook({ ...input, provider: "SEPAY" });
}

interface IngestResult {
  bankTransactionId: bigint;
  created: boolean;
  correlation: "IDENTIFIER" | "EXACT_COMPOSITE" | "NEW" | "AMBIGUOUS";
}

function correlationKey(transaction: CanonicalProviderTransaction): string {
  return [
    transaction.provider,
    transaction.direction,
    transaction.destinationAccount,
    transaction.amount,
    transaction.occurredAt,
    transaction.bankReference ?? "",
    transaction.content,
  ].join("\u001f");
}

async function createReviewCase(
  tx: Prisma.TransactionClient,
  bankTransactionId: bigint,
  reason: PaymentReviewReason,
) {
  const existing = await tx.paymentReviewCase.findFirst({
    where: { bankTransactionId, reason, status: "OPEN" },
    select: { id: true },
  });
  if (!existing) {
    await tx.paymentReviewCase.create({ select: { id: true }, data: { bankTransactionId, reason } });
  }
}

async function ingestCanonicalInTransaction(
  tx: Prisma.TransactionClient,
  transaction: CanonicalProviderTransaction,
  webhookInboxId?: bigint,
): Promise<IngestResult> {
  const identifier = await tx.providerTransactionIdentifier.findUnique({
    where: {
      provider_namespace_externalId: {
        provider: transaction.provider,
        namespace: transaction.identifier.namespace,
        externalId: transaction.identifier.externalId,
      },
    },
    select: { bankTransactionId: true },
  });
  if (identifier) {
    if (webhookInboxId) {
      await tx.bankTransaction.updateMany({
        where: { id: identifier.bankTransactionId, webhookInboxId: null },
        data: { webhookInboxId },
      });
    }
    return { bankTransactionId: identifier.bankTransactionId, created: false, correlation: "IDENTIFIER" };
  }

  const lockKey = correlationKey(transaction);
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;

  const afterLockIdentifier = await tx.providerTransactionIdentifier.findUnique({
    where: {
      provider_namespace_externalId: {
        provider: transaction.provider,
        namespace: transaction.identifier.namespace,
        externalId: transaction.identifier.externalId,
      },
    },
    select: { bankTransactionId: true },
  });
  if (afterLockIdentifier) {
    return { bankTransactionId: afterLockIdentifier.bankTransactionId, created: false, correlation: "IDENTIFIER" };
  }

  const occurredAt = new Date(transaction.occurredAt);
  const amount = BigInt(transaction.amount);
  const exactCandidates = await tx.bankTransaction.findMany({
    where: {
      provider: transaction.provider,
      direction: transaction.direction,
      destinationAccount: transaction.destinationAccount,
      amount,
      occurredAt,
      bankReference: transaction.bankReference,
      content: transaction.content,
    },
    select: { id: true },
    take: 2,
  });

  if (exactCandidates.length === 1) {
    const bankTransactionId = exactCandidates[0].id;
    await tx.providerTransactionIdentifier.create({
      select: { id: true },
      data: {
        bankTransactionId,
        provider: transaction.provider,
        namespace: transaction.identifier.namespace,
        externalId: transaction.identifier.externalId,
      },
    });
    if (webhookInboxId) {
      await tx.bankTransaction.updateMany({ where: { id: bankTransactionId, webhookInboxId: null }, data: { webhookInboxId } });
    }
    return { bankTransactionId, created: false, correlation: "EXACT_COMPOSITE" };
  }

  const created = await tx.bankTransaction.create({
    data: {
      provider: transaction.provider,
      webhookInboxId,
      direction: transaction.direction,
      destinationAccount: transaction.destinationAccount,
      amount,
      occurredAt,
      content: transaction.content,
      bankReference: transaction.bankReference,
      paymentCode: transaction.paymentCode,
      providerPaymentId: transaction.providerPaymentId,
      providerOrderCode: transaction.providerOrderCode === null
        ? null
        : BigInt(transaction.providerOrderCode),
      status: exactCandidates.length > 1 ? "NEEDS_REVIEW" : "UNMATCHED",
      identifiers: {
        create: {
          provider: transaction.provider,
          namespace: transaction.identifier.namespace,
          externalId: transaction.identifier.externalId,
        },
      },
    },
    select: { id: true },
  });
  if (exactCandidates.length > 1) {
    await createReviewCase(tx, created.id, "AMBIGUOUS_PROVIDER_CORRELATION");
  }
  return {
    bankTransactionId: created.id,
    created: true,
    correlation: exactCandidates.length > 1 ? "AMBIGUOUS" : "NEW",
  };
}

export async function ingestCanonicalProviderTransaction(
  transaction: CanonicalProviderTransaction,
  webhookInboxId?: bigint,
): Promise<IngestResult> {
  try {
    return await prisma.$transaction((tx) => ingestCanonicalInTransaction(tx, transaction, webhookInboxId));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const identifier = await prisma.providerTransactionIdentifier.findUnique({
        where: {
          provider_namespace_externalId: {
            provider: transaction.provider,
            namespace: transaction.identifier.namespace,
            externalId: transaction.identifier.externalId,
          },
        },
        select: { bankTransactionId: true },
      });
      if (identifier) return { bankTransactionId: identifier.bankTransactionId, created: false, correlation: "IDENTIFIER" };
    }
    throw error;
  }
}

export async function processWebhookInboxItem(inboxId: bigint): Promise<IngestResult | null> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "webhook_inbox" WHERE "id" = ${inboxId} FOR UPDATE`;
      const inbox = await tx.webhookInbox.findUnique({
        where: { id: inboxId },
        select: { id: true, provider: true, rawBody: true },
      });
      if (!inbox?.rawBody) throw new Error("Dữ liệu gốc của webhook không còn khả dụng.");
      const rawPayload: unknown = JSON.parse(inbox.rawBody);
      if (inbox.provider === "PAYOS") {
        const parsed = payOsWebhookSchema.parse(rawPayload);
        if (!parsed.success || parsed.code !== "00" || parsed.data.code !== "00") {
          throw new Error("Webhook payOS không biểu thị giao dịch thành công.");
        }
        if (isPayOsWebhookRegistrationProbe(parsed.data)) return null;
        return ingestCanonicalInTransaction(tx, normalizePayOsWebhook(parsed.data), inbox.id);
      }
      const parsed = sepayWebhookV1Schema.parse(rawPayload);
      const ingested = await ingestCanonicalInTransaction(tx, normalizeSepayWebhook(parsed), inbox.id);
      return ingested;
    });
    if (result) await processBankTransaction(result.bankTransactionId);
    await prisma.webhookInbox.update({
      select: { id: true },
      where: { id: inboxId },
      data: { status: "PROCESSED", processedAt: new Date(), lockedAt: null, lastError: null },
    });
    return result;
  } catch (error) {
    await prisma.webhookInbox.updateMany({
      where: { id: inboxId, status: { not: "PROCESSED" } },
      data: {
        status: "RETRY",
        attemptCount: { increment: 1 },
        nextAttemptAt: new Date(Date.now() + 60_000),
        lockedAt: null,
        lastError: "Không thể xử lý giao dịch. Hệ thống sẽ tự động thử lại.",
      },
    });
    throw error;
  }
}

export function pickSafeSepayHeaders(headers: Headers): Record<string, string> {
  const allowlist = ["content-type", "user-agent", "x-request-id", "x-sepay-timestamp"];
  return Object.fromEntries(
    allowlist.flatMap((name) => {
      const value = headers.get(name);
      return value ? [[name, value.slice(0, 500)] as const] : [];
    }),
  );
}

export function pickSafePayOsHeaders(headers: Headers): Record<string, string> {
  const allowlist = ["content-type", "user-agent", "x-request-id"];
  return Object.fromEntries(
    allowlist.flatMap((name) => {
      const value = headers.get(name);
      return value ? [[name, value.slice(0, 500)] as const] : [];
    }),
  );
}
