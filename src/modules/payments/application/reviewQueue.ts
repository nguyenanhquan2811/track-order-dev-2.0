import "server-only";

import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";

const queueInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional().default(50),
}).default({ limit: 50 });

/**
 * Read model cho workbench Phase 7. Phase 4 chỉ cung cấp backend DTO an toàn:
 * bigint -> decimal string, timestamp -> ISO, raw payload gated riêng.
 */
export async function getPaymentReviewQueue(input?: unknown) {
  const actor = await requirePermissionV2(PERMISSIONS.PAYMENT.TRANSACTION_VIEW);
  const { limit } = queueInputSchema.parse(input);
  const canViewRaw = actor.permissions.includes(PERMISSIONS.PAYMENT.TRANSACTION_RAW_VIEW);
  const [cases, failedDeliveries, oldestUnreconciled] = await Promise.all([
    prisma.paymentReviewCase.findMany({
      where: { status: "OPEN" },
      take: limit,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        bankTransaction: {
          include: {
            identifiers: { select: { namespace: true, externalId: true } },
            webhookInbox: { select: { rawBody: canViewRaw, safeHeaders: canViewRaw, retentionDeletedAt: true } },
          },
        },
        paymentIntent: {
          select: { publicId: true, expectedAmount: true, status: true, paymentCode: true },
        },
        order: { select: { id: true, orderCode: true, orderStatus: true, paymentStatus: true } },
      },
    }),
    prisma.webhookInbox.findMany({
      where: { status: "FAILED", bankTransactions: { none: {} } },
      take: Math.min(limit, 25),
      orderBy: { receivedAt: "asc" },
      select: {
        id: true,
        provider: true,
        attemptCount: true,
        receivedAt: true,
        rawBody: canViewRaw,
        safeHeaders: canViewRaw,
        retentionDeletedAt: true,
      },
    }),
    prisma.bankTransaction.findFirst({
      where: { reconciliationStatus: "UNRECONCILED" },
      orderBy: { occurredAt: "asc" },
      select: { occurredAt: true },
    }),
  ]);

  return {
    permissions: {
      canLink: actor.permissions.includes(PERMISSIONS.PAYMENT.APPROVE),
      canViewRaw,
    },
    cases: cases.map((reviewCase) => ({
      id: reviewCase.id.toString(),
      reason: reviewCase.reason,
      candidateCode: reviewCase.candidateCode,
      createdAt: reviewCase.createdAt.toISOString(),
      order: reviewCase.order,
      intent: reviewCase.paymentIntent ? {
        publicId: reviewCase.paymentIntent.publicId,
        expectedAmount: reviewCase.paymentIntent.expectedAmount.toString(),
        status: reviewCase.paymentIntent.status,
        paymentCode: reviewCase.paymentIntent.paymentCode,
      } : null,
      transaction: {
        id: reviewCase.bankTransaction.id.toString(),
        provider: reviewCase.bankTransaction.provider,
        providerPaymentId: reviewCase.bankTransaction.providerPaymentId,
        providerOrderCode: reviewCase.bankTransaction.providerOrderCode?.toString() ?? null,
        direction: reviewCase.bankTransaction.direction,
        destinationAccount: reviewCase.bankTransaction.destinationAccount,
        amount: reviewCase.bankTransaction.amount.toString(),
        occurredAt: reviewCase.bankTransaction.occurredAt.toISOString(),
        content: reviewCase.bankTransaction.content,
        bankReference: reviewCase.bankTransaction.bankReference,
        paymentCode: reviewCase.bankTransaction.paymentCode,
        status: reviewCase.bankTransaction.status,
        reconciliationStatus: reviewCase.bankTransaction.reconciliationStatus,
        identifiers: reviewCase.bankTransaction.identifiers,
        raw: canViewRaw ? {
          body: reviewCase.bankTransaction.webhookInbox?.rawBody ?? null,
          headers: reviewCase.bankTransaction.webhookInbox?.safeHeaders ?? null,
          retentionDeletedAt: reviewCase.bankTransaction.webhookInbox?.retentionDeletedAt?.toISOString() ?? null,
        } : undefined,
      },
    })),
    failedDeliveries: failedDeliveries.map((delivery) => ({
      id: delivery.id.toString(),
      provider: delivery.provider,
      attemptCount: delivery.attemptCount,
      lastError: "Không thể xử lý dữ liệu webhook sau nhiều lần thử.",
      receivedAt: delivery.receivedAt.toISOString(),
      raw: canViewRaw ? {
        body: delivery.rawBody,
        headers: delivery.safeHeaders,
        retentionDeletedAt: delivery.retentionDeletedAt?.toISOString() ?? null,
      } : undefined,
    })),
    oldestUnreconciledAt: oldestUnreconciled?.occurredAt.toISOString() ?? null,
  };
}
