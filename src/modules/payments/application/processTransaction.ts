import "server-only";

import { Prisma, type PaymentReviewReason } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { NOTIFICATION_EVENT_CODES } from "@/modules/notifications/catalog";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { publishCommittedOrderMutation } from "@/modules/orders/application/commands/mutationSupport";
import { decidePaymentMatch, PAYMENT_CODE_PATTERN, type MatchIntentCandidate } from "../domain/matching";
import { readPaymentEnvironmentFlags } from "../config";
import { publishCommittedPublicPaymentSignal } from "../publicRealtime";
import { selectPaymentIntentCandidate } from "../domain/candidateSelection";

const candidateInclude = {
  providerRequest: true,
  order: {
    select: {
      id: true,
      orderCode: true,
      orderStatus: true,
      paymentStatus: true,
      createdById: true,
      deliveryPersonId: true,
      version: true,
    },
  },
} satisfies Prisma.PaymentIntentInclude;

async function findTransactionCandidates(
  tx: Prisma.TransactionClient,
  transaction: {
    provider: "PAYOS" | "SEPAY";
    providerPaymentId: string | null;
    providerOrderCode: bigint | null;
    paymentCode: string | null;
  },
) {
  if (transaction.provider === "PAYOS") {
    const clauses: Prisma.PaymentProviderRequestWhereInput[] = [];
    if (transaction.providerPaymentId) clauses.push({ providerPaymentId: transaction.providerPaymentId });
    if (transaction.providerOrderCode !== null) clauses.push({ providerOrderCode: transaction.providerOrderCode });
    if (clauses.length === 0) return [];
    return tx.paymentIntent.findMany({
      where: { provider: "PAYOS", providerRequest: { is: { provider: "PAYOS", OR: clauses } } },
      include: candidateInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 2,
    });
  }
  return transaction.paymentCode && PAYMENT_CODE_PATTERN.test(transaction.paymentCode)
    ? tx.paymentIntent.findMany({
        where: { provider: "SEPAY", paymentCode: transaction.paymentCode },
        include: candidateInclude,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      })
    : [];
}

async function ensureReviewCase(
  tx: Prisma.TransactionClient,
  input: {
    bankTransactionId: bigint;
    reason: PaymentReviewReason;
    paymentIntentId?: number;
    orderId?: number;
    candidateCode?: string | null;
  },
) {
  const existing = await tx.paymentReviewCase.findFirst({
    where: {
      bankTransactionId: input.bankTransactionId,
      reason: input.reason,
      status: "OPEN",
    },
    select: { id: true },
  });
  if (!existing) {
    await tx.paymentReviewCase.create({
      data: {
        bankTransactionId: input.bankTransactionId,
        reason: input.reason,
        paymentIntentId: input.paymentIntentId,
        orderId: input.orderId,
        candidateCode: input.candidateCode,
      },
    });
  }
  await tx.bankTransaction.update({
    where: { id: input.bankTransactionId },
    data: { status: "NEEDS_REVIEW" },
  });
}

export async function processBankTransaction(bankTransactionId: bigint) {
  const committed = await prisma.$transaction(async (tx) => {
    const initialTransaction = await tx.bankTransaction.findUnique({ where: { id: bankTransactionId } });
    if (!initialTransaction) throw new Error("Không tìm thấy giao dịch ngân hàng.");
    if (["AUTO_APPROVED", "MANUALLY_ALLOCATED", "IGNORED", "DISPUTED"].includes(initialTransaction.status)) {
      return { decision: initialTransaction.status, mutation: null };
    }
    const deferredReview = await tx.paymentReviewCase.findFirst({
      where: {
        bankTransactionId,
        reason: { in: ["AMBIGUOUS_PROVIDER_CORRELATION", "AUTO_APPROVAL_DISABLED", "SHADOW_MODE"] },
        status: "OPEN",
      },
      select: { id: true, reason: true },
    });
    // Reviews created while rollout gates are closed must remain manual work.
    // A later retry must not silently auto-approve them after configuration changes.
    if (deferredReview) return { decision: deferredReview.reason, mutation: null };

    const paymentCode = initialTransaction.paymentCode;
    const candidateRows = await findTransactionCandidates(tx, initialTransaction);
    const initialSelection = selectPaymentIntentCandidate(candidateRows, initialTransaction);
    const candidateOrderId = initialSelection.candidate?.order.id ?? candidateRows[0]?.order.id;

    if (candidateOrderId) {
      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${candidateOrderId} FOR UPDATE`;
      const intentIds = candidateRows.map((candidate) => candidate.id).sort((a, b) => a - b);
      if (intentIds.length > 0) {
        await tx.$queryRaw`SELECT "id" FROM "payment_intents" WHERE "id" IN (${Prisma.join(intentIds)}) ORDER BY "id" FOR UPDATE`;
      }
    }
    await tx.$queryRaw`SELECT "id" FROM "bank_transactions" WHERE "id" = ${bankTransactionId} FOR UPDATE`;

    const transaction = await tx.bankTransaction.findUnique({
      where: { id: bankTransactionId },
      include: { allocations: { where: { releasedAt: null }, select: { id: true } } },
    });
    if (!transaction) throw new Error("Giao dịch ngân hàng không còn tồn tại trong lúc xử lý.");
    if (["AUTO_APPROVED", "MANUALLY_ALLOCATED", "IGNORED", "DISPUTED"].includes(transaction.status)) {
      return { decision: transaction.status, mutation: null };
    }

    const refreshedCandidates = await findTransactionCandidates(tx, transaction);
    if (transaction.provider === "PAYOS" && refreshedCandidates.length === 0) {
      await ensureReviewCase(tx, {
        bankTransactionId,
        reason: "PROVIDER_REQUEST_NOT_FOUND",
        candidateCode: paymentCode,
      });
      return { decision: "PROVIDER_REQUEST_NOT_FOUND", mutation: null };
    }
    if (transaction.provider === "PAYOS" && refreshedCandidates.length > 1) {
      await ensureReviewCase(tx, {
        bankTransactionId,
        reason: "PROVIDER_REQUEST_MISMATCH",
        candidateCode: paymentCode,
      });
      return { decision: "PROVIDER_REQUEST_MISMATCH", mutation: null };
    }
    const selection = selectPaymentIntentCandidate(refreshedCandidates, transaction);
    if (selection.ambiguous) {
      await ensureReviewCase(tx, {
        bankTransactionId,
        reason: "AMBIGUOUS_PAYMENT_CODE",
        candidateCode: paymentCode,
      });
      return { decision: "AMBIGUOUS_PAYMENT_CODE", mutation: null };
    }

    const selected = selection.candidate;
    if (
      transaction.provider === "PAYOS"
      && selected?.providerRequest
      && transaction.providerPaymentId
      && selected.providerRequest.providerPaymentId === null
    ) {
      await tx.paymentProviderRequest.update({
        where: { id: selected.providerRequest.id },
        data: {
          providerPaymentId: transaction.providerPaymentId,
          providerStatus: "PAID",
          lastSyncedAt: new Date(),
        },
      });
    }
    if (transaction.provider === "PAYOS" && selected?.providerRequest && (
      (transaction.providerPaymentId !== null
        && selected.providerRequest.providerPaymentId !== null
        && selected.providerRequest.providerPaymentId !== transaction.providerPaymentId)
      || (transaction.providerOrderCode !== null
        && selected.providerRequest.providerOrderCode !== transaction.providerOrderCode)
    )) {
      await ensureReviewCase(tx, {
        bankTransactionId,
        reason: "PROVIDER_REQUEST_MISMATCH",
        paymentIntentId: selected.id,
        orderId: selected.order.id,
        candidateCode: paymentCode,
      });
      return { decision: "PROVIDER_REQUEST_MISMATCH", mutation: null };
    }
    const hasPriorTransaction = selected
      ? (await tx.paymentAllocation.count({
          where: { paymentIntentId: selected.id, releasedAt: null, bankTransactionId: { not: bankTransactionId } },
        })) > 0 || (await tx.paymentReviewCase.count({
          where: { paymentIntentId: selected.id, bankTransactionId: { not: bankTransactionId } },
        })) > 0
      : false;
    const matchCandidates: MatchIntentCandidate[] = selected ? [{
      id: selected.id,
      status: selected.status,
      accountNumberSnapshot: selected.providerRequest?.destinationAccount ?? selected.accountNumberSnapshot,
      expectedAmount: selected.expectedAmount,
      orderStatus: selected.order.orderStatus,
      orderPaymentStatus: selected.order.paymentStatus,
      hasPriorTransaction,
    }] : [];
    const settings = await tx.paymentSettings.findUnique({ where: { id: 1 } });
    const environment = readPaymentEnvironmentFlags();
    const decision = decidePaymentMatch({
      direction: transaction.direction,
      destinationAccount: transaction.destinationAccount,
      amount: transaction.amount,
      paymentCode: transaction.paymentCode,
      alreadyAllocated: transaction.allocations.length > 0,
      providerVerified: true,
    }, matchCandidates, {
      enabled: environment.featureEnabled &&
        environment.webhookIngestEnabled &&
        environment.autoApprovalEnabled &&
        Boolean(settings?.autoApprovalEnabled),
      shadowMode: environment.shadowMode,
      maxAmount: settings?.autoApprovalMaxAmount ?? BigInt(50_000_000),
    });

    if (decision.kind === "IGNORE") {
      await tx.bankTransaction.update({ where: { id: bankTransactionId }, data: { status: "IGNORED" } });
      return { decision: decision.reason, mutation: null };
    }
    if (decision.kind === "REVIEW") {
      await ensureReviewCase(tx, {
        bankTransactionId,
        reason: decision.reason,
        paymentIntentId: selected?.id,
        orderId: selected?.order.id,
        candidateCode: paymentCode,
      });
      const transitionToReview = selected
        && !["AUTO_APPROVAL_DISABLED", "SHADOW_MODE", "UNVERIFIED_PROVIDER_EVENT"].includes(decision.reason)
        && selected.order.orderStatus !== "CANCELLED"
        && !["PAID", "CASH", "AWAIT_APPROVAL"].includes(selected.order.paymentStatus);
      if (!transitionToReview || !selected) {
        return { decision: decision.reason, mutation: null };
      }
      const orderUpdate = await tx.order.updateMany({
        where: {
          id: selected.order.id,
          version: selected.order.version,
          paymentStatus: { in: ["NOT_CONFIRMED", "PAY_LATER", "DEBT"] },
        },
        data: { paymentStatus: "AWAIT_APPROVAL", version: { increment: 1 } },
      });
      if (orderUpdate.count !== 1) {
        return { decision: decision.reason, mutation: null };
      }
      const log = await tx.orderStatusLog.create({
        data: {
          orderId: selected.order.id,
          fromStatus: selected.order.orderStatus,
          toStatus: selected.order.orderStatus,
          fromPayment: selected.order.paymentStatus,
          toPayment: "AWAIT_APPROVAL",
          note: `Nhận giao dịch ${transaction.amount.toLocaleString("vi-VN")}đ, mã ${
            transaction.paymentCode || "không xác định"
          }; cần kế toán kiểm tra`,
          changedById: null,
          typeNotification: "PAYMENT_ACTIVITY",
        },
        select: { id: true },
      });
      await tx.paymentAuditEvent.create({
        data: {
          eventType: "PAYMENT_REVIEW_REQUIRED",
          orderId: selected.order.id,
          paymentIntentId: selected.id,
          bankTransactionId,
          actorType: "SYSTEM",
          actorDisplay: "Hệ thống thanh toán",
          decisionSource: "SYSTEM",
          reason: decision.reason,
          metadata: {
            amount: transaction.amount.toString(),
            paymentCode: transaction.paymentCode,
            matcherVersion: "exact-v1",
          },
        },
      });
      const notificationBatch = await prepareOrderNotifications(tx, [{
        eventCode: NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
        typeNotification: "PAYMENT_ACTIVITY",
        orderId: selected.order.id,
        orderCode: selected.order.orderCode,
        orderCreatorId: selected.order.createdById,
        currentDeliveryPersonId: selected.order.deliveryPersonId,
        oldDeliveryPersonId: selected.order.deliveryPersonId,
        newDeliveryPersonId: selected.order.deliveryPersonId,
        actor: { id: null, name: "Hệ thống thanh toán", type: "SYSTEM" },
        logId: log.id,
        toStatus: selected.order.orderStatus,
        toPayment: "AWAIT_APPROVAL",
      }]);
      return {
        decision: decision.reason,
        mutation: {
          orderId: selected.order.id,
          orderCode: selected.order.orderCode,
          createdById: selected.order.createdById,
          logId: log.id,
          typeNotification: "PAYMENT_ACTIVITY" as const,
          recipients: notificationBatch.recipients,
          pushDeliveryIds: notificationBatch.pushDeliveryIds,
          version: selected.order.version + 1,
          publicPaymentId: selected.publicId,
          publicStatus: "AWAIT_APPROVAL" as const,
        },
      };
    }
    if (!selected) throw new Error("Không tìm thấy yêu cầu thanh toán để tự động xác nhận.");

    const intentUpdate = await tx.paymentIntent.updateMany({
      where: { id: selected.id, status: "ACTIVE" },
      data: { status: "PAID", paidAt: new Date(), closedAt: new Date() },
    });
    const orderUpdate = await tx.order.updateMany({
      where: {
        id: selected.order.id,
        orderStatus: { not: "CANCELLED" },
        paymentStatus: { not: "PAID" },
      },
      data: { paymentStatus: "PAID", version: { increment: 1 } },
    });
    if (intentUpdate.count !== 1 || orderUpdate.count !== 1) {
      throw new Error("Dữ liệu thanh toán vừa thay đổi; không thể tự động xác nhận.");
    }
    await tx.paymentProviderRequest.updateMany({
      where: { paymentIntentId: selected.id, provider: "PAYOS" },
      data: { status: "COMPLETED", providerStatus: "PAID", lastSyncedAt: new Date(), lockedAt: null },
    });
    await tx.paymentAllocation.create({
      data: {
        bankTransactionId,
        paymentIntentId: selected.id,
        allocatedAmount: transaction.amount,
        source: "AUTO",
      },
    });
    await tx.bankTransaction.update({ where: { id: bankTransactionId }, data: { status: "AUTO_APPROVED" } });
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: selected.order.id,
        fromStatus: selected.order.orderStatus,
        toStatus: selected.order.orderStatus,
        fromPayment: selected.order.paymentStatus,
        toPayment: "PAID",
        note: `Tự động xác nhận giao dịch ${transaction.amount.toLocaleString("vi-VN")}đ, mã ${
          transaction.paymentCode || "không xác định"
        } khớp tuyệt đối`,
        changedById: null,
        typeNotification: "UPDATE_PAYMENT_STATUS",
      },
      select: { id: true },
    });
    await tx.paymentAuditEvent.create({
      data: {
        eventType: "PAYMENT_AUTO_CONFIRMED",
        orderId: selected.order.id,
        paymentIntentId: selected.id,
        bankTransactionId,
        actorType: "SYSTEM",
        actorId: null,
        actorDisplay: "Hệ thống thanh toán",
        decisionSource: "AUTO",
        metadata: {
          amount: transaction.amount.toString(),
          paymentCode: transaction.paymentCode,
          matcherVersion: "exact-v1",
        },
      },
    });
    const notificationBatch = await prepareOrderNotifications(tx, [{
      eventCode: NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
      typeNotification: "PAYMENT_ACTIVITY",
      orderId: selected.order.id,
      orderCode: selected.order.orderCode,
      orderCreatorId: selected.order.createdById,
      currentDeliveryPersonId: selected.order.deliveryPersonId,
      oldDeliveryPersonId: selected.order.deliveryPersonId,
      newDeliveryPersonId: selected.order.deliveryPersonId,
      actor: { id: null, name: "Hệ thống thanh toán", type: "SYSTEM" },
      logId: log.id,
      toStatus: selected.order.orderStatus,
      toPayment: "PAID",
    }]);
    return {
      decision: "AUTO_APPROVED",
      mutation: {
        orderId: selected.order.id,
        orderCode: selected.order.orderCode,
        createdById: selected.order.createdById,
        logId: log.id,
        typeNotification: "PAYMENT_ACTIVITY" as const,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: selected.order.version + 1,
        publicPaymentId: selected.publicId,
        publicStatus: "PAID" as const,
      },
    };
  });

  if (committed.mutation) {
    publishCommittedOrderMutation({ id: 0, name: "Hệ thống thanh toán" }, committed.mutation);
    publishCommittedPublicPaymentSignal({
      publicPaymentId: committed.mutation.publicPaymentId,
      publicStatus: committed.mutation.publicStatus,
      updatedAt: new Date().toISOString(),
      evidenceSubmitted: false,
    });
  }
  return { decision: committed.decision };
}
