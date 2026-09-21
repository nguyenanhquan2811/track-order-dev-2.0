import "server-only";

import { Prisma, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  buildOrderVisibilityWhere,
  requireActor,
} from "@/modules/authz";
import { NOTIFICATION_EVENT_CODES } from "@/modules/notifications/catalog";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { publishCommittedOrderMutation } from "@/modules/orders/application/commands/mutationSupport";
import { validateManualAllocation } from "../domain/manualAllocation";
import { publishCommittedPublicPaymentSignal } from "../publicRealtime";
import { PaymentConfigurationError, rotatePaymentIntent } from "./intentLifecycle";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

const decimalId = z.string().regex(/^[1-9][0-9]*$/, "Mã dữ liệu không hợp lệ.");
const approveSchema = z.object({
  orderId: z.number().int().positive(),
  paymentIntentId: z.number().int().positive(),
  transactionIds: z.array(decimalId).max(20),
  note: z.string().trim().max(1000).optional().nullable(),
  version: z.number().int().nonnegative(),
});
const rejectSchema = z.object({
  orderId: z.number().int().positive(),
  paymentIntentId: z.number().int().positive(),
  note: z.string().trim().min(2, "Vui lòng nhập lý do từ chối.").max(1000),
  version: z.number().int().nonnegative(),
});
const reconcileSchema = z.object({
  transactionId: decimalId,
  status: z.enum(["RECONCILED", "DISPUTED"]),
  note: z.string().trim().max(1000).optional().nullable(),
}).superRefine((value, context) => {
  if (value.status === "DISPUTED" && !value.note?.trim()) {
    context.addIssue({ code: "custom", path: ["note"], message: "Vui lòng nhập lý do đánh dấu có tranh chấp." });
  }
});
const linkReviewSchema = z.object({
  reviewCaseId: decimalId,
  orderCode: z.string().trim().toUpperCase().regex(/^BH[0-9]{3,5}$/, "Mã đơn hàng không hợp lệ."),
  note: z.string().trim().min(2, "Vui lòng nhập ghi chú liên kết.").max(1000),
});

export class PaymentOperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentOperationError";
  }
}

function assertAuthorized(
  allowed: boolean,
  message = "Bạn không có quyền thực hiện thao tác thanh toán này.",
): void {
  if (!allowed) throw new PaymentOperationError(message);
}

async function signedEvidenceUrls(files: Array<{
  id: bigint;
  storageBucket: string;
  storageKey: string | null;
  mimeType: string;
  sizeBytes: number;
}>) {
  return Promise.all(files.map(async (file) => {
    if (!file.storageKey) return { ...file, id: file.id.toString(), url: null };
    const { data, error } = await supabaseAdmin.storage
      .from(file.storageBucket)
      .createSignedUrl(file.storageKey, 15 * 60);
    return {
      id: file.id.toString(),
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      url: error ? null : data?.signedUrl ?? null,
    };
  }));
}

// Both review cases and allocations expose the same transaction DTO.
const operationsTransactionSelect = {
  id: true,
  direction: true,
  amount: true,
  occurredAt: true,
  content: true,
  bankReference: true,
  providerPaymentId: true,
  providerOrderCode: true,
  paymentCode: true,
  destinationAccount: true,
  status: true,
  reconciliationStatus: true,
  identifiers: true,
} satisfies Prisma.BankTransactionSelect;

export async function getPaymentOperations(orderId: number) {
  const actor = await requireActor();
  const order = await prisma.order.findFirst({
    where: { AND: [{ id: orderId }, buildOrderVisibilityWhere(actor, "detail")] },
    select: {
      id: true,
      orderCode: true,
      orderStatus: true,
      paymentStatus: true,
      totalAmount: true,
      version: true,
      createdById: true,
      deliveryPersonId: true,
      paymentIntents: {
        take: 1,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          publicId: true,
          status: true,
          expectedAmount: true,
          currency: true,
          paymentCode: true,
          bankNameSnapshot: true,
          accountNumberSnapshot: true,
          accountNameSnapshot: true,
          createdAt: true,
          paidAt: true,
          providerRequest: {
            select: {
              status: true,
              providerPaymentId: true,
              providerOrderCode: true,
              providerStatus: true,
              readyAt: true,
              lastError: true,
            },
          },
          allocations: {
            where: { releasedAt: null },
            select: {
              bankTransactionId: true,
              bankTransaction: { select: operationsTransactionSelect },
            },
          },
          reviewCases: {
            where: { status: "OPEN" },
            select: {
              id: true,
              bankTransactionId: true,
              reason: true,
              createdAt: true,
              bankTransaction: { select: operationsTransactionSelect },
            },
            orderBy: { createdAt: "asc" },
          },
          evidenceSubmissions: {
            select: {
              publicId: true,
              customerNote: true,
              createdAt: true,
              files: { orderBy: { createdAt: "asc" } },
            },
          },
        },
      },
    },
  });
  if (!order) throw new PaymentOperationError("Không tìm thấy đơn hàng hoặc bạn không có quyền truy cập.");
  const orderContext = { createdById: order.createdById, deliveryPersonId: order.deliveryPersonId };
  const canViewOperations = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.OPERATIONS_VIEW, orderContext).allowed;
  const canApprove = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE, orderContext).allowed;
  const canReconcile = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.TRANSACTION_RECONCILE, orderContext).allowed;
  const canRetryProviderRequest = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.PROVIDER_REQUEST_RETRY, orderContext).allowed;
  assertAuthorized(canViewOperations || canApprove || canReconcile || canRetryProviderRequest, "Bạn không có quyền xem thông tin thanh toán.");
  const intent = order.paymentIntents[0];
  const canViewTransactions = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.TRANSACTION_VIEW, undefined).allowed;
  const canViewEvidence = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.EVIDENCE_VIEW, undefined).allowed;
  if (!intent) {
    return {
      order: { ...order, totalAmount: order.totalAmount?.toString() ?? null, paymentIntents: undefined },
      intent: null,
      permissions: {
        canApprove: false,
        canReconcile: false,
        canViewRaw: false,
        canRetryProviderRequest: false,
      },
    };
  }
  const evidenceFiles = canViewEvidence
    ? intent.evidenceSubmissions.flatMap((submission) => submission.files)
    : [];
  const signedFiles = await signedEvidenceUrls(evidenceFiles);
  const candidateTransactions = new Map<string, (typeof intent.reviewCases)[number]["bankTransaction"]>();
  intent.reviewCases.forEach((review) => candidateTransactions.set(review.bankTransaction.id.toString(), review.bankTransaction));
  intent.allocations.forEach((allocation) => candidateTransactions.set(allocation.bankTransaction.id.toString(), allocation.bankTransaction));

  return {
    order: {
      id: order.id,
      orderCode: order.orderCode,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      totalAmount: order.totalAmount?.toString() ?? null,
      version: order.version,
    },
    intent: {
      id: intent.id,
      publicId: intent.publicId,
      status: intent.status,
      expectedAmount: intent.expectedAmount.toString(),
      currency: intent.currency,
      paymentCode: intent.paymentCode,
      bankName: intent.bankNameSnapshot,
      accountNumber: intent.accountNumberSnapshot,
      accountName: intent.accountNameSnapshot,
      createdAt: intent.createdAt.toISOString(),
      paidAt: intent.paidAt?.toISOString() ?? null,
      providerRequest: intent.providerRequest ? {
        status: intent.providerRequest.status,
        providerPaymentId: canViewTransactions ? intent.providerRequest.providerPaymentId : null,
        providerOrderCode: canViewTransactions ? intent.providerRequest.providerOrderCode.toString() : null,
        providerStatus: intent.providerRequest.providerStatus,
        readyAt: intent.providerRequest.readyAt?.toISOString() ?? null,
        lastError: intent.providerRequest.lastError,
      } : null,
      transactions: (canViewTransactions ? Array.from(candidateTransactions.values()) : []).map((transaction) => ({
        id: transaction.id.toString(),
        direction: transaction.direction,
        amount: transaction.amount.toString(),
        occurredAt: transaction.occurredAt.toISOString(),
        content: transaction.content,
        bankReference: transaction.bankReference,
        providerPaymentId: transaction.providerPaymentId,
        providerOrderCode: transaction.providerOrderCode?.toString() ?? null,
        paymentCode: transaction.paymentCode,
        destinationAccount: transaction.destinationAccount,
        status: transaction.status,
        reconciliationStatus: transaction.reconciliationStatus,
        identifiers: transaction.identifiers,
        allocated: intent.allocations.some((allocation) => allocation.bankTransactionId === transaction.id),
      })),
      reviews: (canViewTransactions ? intent.reviewCases : []).map((review) => ({
        id: review.id.toString(),
        transactionId: review.bankTransactionId.toString(),
        reason: review.reason,
        createdAt: review.createdAt.toISOString(),
      })),
      evidence: (canViewEvidence ? intent.evidenceSubmissions : []).map((submission) => ({
        id: submission.publicId,
        note: submission.customerNote,
        createdAt: submission.createdAt.toISOString(),
        files: signedFiles,
      })),
    },
    permissions: {
      canApprove,
      canReconcile,
      canViewRaw: authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.TRANSACTION_RAW_VIEW, undefined).allowed,
      canRetryProviderRequest,
    },
  };
}

function paymentNotificationDraft(order: {
  id: number;
  orderCode: string;
  orderStatus: "CREATED" | "NO_STOCK" | "PREPARING" | "PREPARED" | "DELIVERING" | "DELIVERED" | "CANCELLED";
  createdById: number;
  deliveryPersonId: number | null;
}, actor: { id: number; name: string }, logId: number, toPayment: "PAID" | "NOT_CONFIRMED" | "AWAIT_APPROVAL") {
  return {
    eventCode: NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
    typeNotification: TypeNotification.PAYMENT_ACTIVITY,
    orderId: order.id,
    orderCode: order.orderCode,
    orderCreatorId: order.createdById,
    currentDeliveryPersonId: order.deliveryPersonId,
    oldDeliveryPersonId: order.deliveryPersonId,
    newDeliveryPersonId: order.deliveryPersonId,
    actor: { id: actor.id, name: actor.name, type: "USER" as const },
    logId,
    toStatus: order.orderStatus,
    toPayment,
  };
}

export async function approvePaymentManually(input: unknown) {
  const data = approveSchema.parse(input);
  const actor = await requireActor();
  const transactionIds = data.transactionIds.map(BigInt).sort((left, right) => left < right ? -1 : 1);
  const committed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${data.orderId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "payment_intents" WHERE "id" = ${data.paymentIntentId} FOR UPDATE`;
    if (transactionIds.length > 0) {
      await tx.$queryRaw`SELECT "id" FROM "bank_transactions" WHERE "id" IN (${Prisma.join(transactionIds)}) ORDER BY "id" FOR UPDATE`;
    }
    const order = await tx.order.findUnique({ where: { id: data.orderId } });
    if (!order) throw new PaymentOperationError("Không tìm thấy đơn hàng.");
    const authorization = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE, order);
    assertAuthorized(authorization.allowed);
    const intent = await tx.paymentIntent.findUnique({
      where: { id: data.paymentIntentId },
      include: { providerRequest: { select: { status: true } } },
    });
    if (!intent || intent.orderId !== order.id) {
      throw new PaymentOperationError("Yêu cầu thanh toán không thuộc đơn hàng này.");
    }
    if (order.paymentStatus === "PAID" && intent.status === "PAID") {
      return { unchanged: true as const, mutation: null, version: order.version };
    }
    if (order.version !== data.version) {
      throw new PaymentOperationError("Đơn hàng vừa được cập nhật. Vui lòng tải lại trước khi duyệt.");
    }
    if (order.paymentStatus !== "AWAIT_APPROVAL") {
      throw new PaymentOperationError("Chỉ có thể duyệt thanh toán đang ở trạng thái chờ kiểm tra.");
    }
    if (intent.status !== "ACTIVE") {
      throw new PaymentOperationError("Yêu cầu thanh toán không còn hiệu lực.");
    }
    const [transactions, evidenceCount, legacyEvidenceCount] = await Promise.all([
      tx.bankTransaction.findMany({
        where: { id: { in: transactionIds } },
        include: {
          allocations: { where: { releasedAt: null }, select: { id: true } },
          reviewCases: {
            where: { status: "OPEN" },
            select: { paymentIntentId: true, orderId: true },
          },
        },
      }),
      tx.paymentEvidenceSubmission.count({ where: { paymentIntentId: intent.id } }),
      tx.deliveryPhoto.count({
        where: { orderId: order.id, photoType: "CONFIRM_RECEIPT_PAYMENT" },
      }),
    ]);
    if (transactions.length !== transactionIds.length) {
      throw new PaymentOperationError("Không tìm thấy một hoặc nhiều giao dịch đã chọn.");
    }
    if (transactions.some((transaction) => transaction.direction !== "IN")) {
      throw new PaymentOperationError("Chỉ có thể phân bổ giao dịch tiền vào.");
    }
    if (transactions.some((transaction) => !transaction.reviewCases.some((review) =>
      review.paymentIntentId === intent.id && review.orderId === order.id
    ))) {
      throw new PaymentOperationError("Một giao dịch chưa được liên kết với yêu cầu thanh toán của đơn hàng này.");
    }
    const proofCount = evidenceCount + legacyEvidenceCount;
    if (transactions.length === 0 && proofCount === 0) {
      throw new PaymentOperationError("Cần có giao dịch ngân hàng hoặc ảnh xác nhận trước khi duyệt.");
    }
    if (transactions.length === 0 && proofCount > 0 && !data.note?.trim()) {
      throw new PaymentOperationError("Vui lòng nhập ghi chú khi duyệt chỉ dựa trên ảnh xác nhận.");
    }
    if (transactions.length > 0) {
      const validation = validateManualAllocation(
        transactions.map((transaction) => ({
          transactionId: transaction.id,
          amount: transaction.amount,
          isAvailable: transaction.allocations.length === 0,
        })),
        intent.expectedAmount,
        data.note,
      );
      if (!validation.ok) {
        const messages = {
          NO_TRANSACTIONS: "Vui lòng chọn ít nhất một giao dịch.",
          DUPLICATE_TRANSACTION: "Danh sách giao dịch có mục bị trùng.",
          TRANSACTION_UNAVAILABLE: "Một giao dịch đã được phân bổ cho thanh toán khác.",
          INVALID_AMOUNT: "Một giao dịch có số tiền không hợp lệ.",
          NOTE_REQUIRED: "Vui lòng nhập ghi chú khi tổng tiền khác số tiền cần thanh toán.",
        } as const;
        throw new PaymentOperationError(messages[validation.code]);
      }
      await tx.paymentAllocation.createMany({
        data: transactions.map((transaction) => ({
          bankTransactionId: transaction.id,
          paymentIntentId: intent.id,
          allocatedAmount: transaction.amount,
          source: "MANUAL_TRANSACTION",
          allocatedById: actor.id,
          note: data.note?.trim() || null,
        })),
      });
      await tx.bankTransaction.updateMany({
        where: { id: { in: transactionIds } },
        data: { status: "MANUALLY_ALLOCATED" },
      });
    }
    const now = new Date();
    await tx.paymentIntent.update({
      where: { id: intent.id },
      data: { status: "PAID", paidAt: now, closedAt: now },
    });
    if (intent.providerRequest && !["CANCELLED", "COMPLETED"].includes(intent.providerRequest.status)) {
      const createMayBeInFlight = intent.providerRequest.status === "PROVISIONING";
      await tx.paymentProviderRequest.updateMany({
        where: {
          paymentIntentId: intent.id,
          provider: "PAYOS",
          status: { notIn: ["CANCELLED", "COMPLETED"] },
        },
        data: {
          status: "CANCEL_PENDING",
          nextAttemptAt: createMayBeInFlight
            ? new Date(now.getTime() + 5 * 60_000)
            : now,
          lockedAt: createMayBeInFlight ? undefined : null,
          lastError: null,
        },
      });
    }
    const updated = await tx.order.updateMany({
      where: { id: order.id, version: data.version, paymentStatus: "AWAIT_APPROVAL" },
      data: { paymentStatus: "PAID", version: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw new PaymentOperationError("Đơn hàng vừa được cập nhật. Vui lòng tải lại và thử lại.");
    }
    await tx.paymentReviewCase.updateMany({
      where: { status: "OPEN", paymentIntentId: intent.id },
      data: {
        status: "RESOLVED",
        resolution: "APPROVED",
        resolutionNote: data.note?.trim() || null,
        resolvedById: actor.id,
        resolvedAt: now,
      },
    });
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        fromPayment: order.paymentStatus,
        toPayment: "PAID",
        note: `Xác nhận thanh toán ${intent.expectedAmount.toLocaleString("vi-VN")}đ${
          data.note?.trim() ? ` — ${data.note.trim()}` : ""
        }`,
        changedById: actor.id,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
      },
      select: { id: true },
    });
    await tx.paymentAuditEvent.create({
      data: {
        eventType: "PAYMENT_MANUALLY_APPROVED",
        orderId: order.id,
        paymentIntentId: intent.id,
        actorType: "USER",
        actorId: actor.id,
        actorDisplay: actor.name,
        decisionSource: transactions.length > 0 ? "MANUAL_TRANSACTION" : "MANUAL_EVIDENCE",
        metadata: {
          transactionIds: transactionIds.map(String),
          allocatedTotal: transactions.reduce((sum, transaction) => sum + transaction.amount, BigInt(0)).toString(),
          expectedAmount: intent.expectedAmount.toString(),
          note: data.note?.trim() || null,
        },
      },
    });
    const notificationBatch = await prepareOrderNotifications(tx, [paymentNotificationDraft(order, actor, log.id, "PAID")]);
    return {
      unchanged: false as const,
      version: order.version + 1,
      mutation: {
        orderId: order.id,
        orderCode: order.orderCode,
        createdById: order.createdById,
        logId: log.id,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: order.version + 1,
        publicPaymentId: intent.publicId,
      },
    };
  });
  if (committed.mutation) {
    publishCommittedOrderMutation(actor, committed.mutation);
    publishCommittedPublicPaymentSignal({
      publicPaymentId: committed.mutation.publicPaymentId,
      publicStatus: "PAID",
      updatedAt: new Date().toISOString(),
      evidenceSubmitted: false,
    });
  }
  return { success: true as const, unchanged: committed.unchanged, version: committed.version };
}

export async function rejectPaymentReview(input: unknown) {
  const data = rejectSchema.parse(input);
  const actor = await requireActor();
  const committed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${data.orderId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "payment_intents" WHERE "id" = ${data.paymentIntentId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: data.orderId } });
    if (!order) throw new PaymentOperationError("Không tìm thấy đơn hàng.");
    const authorization = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE, order);
    assertAuthorized(authorization.allowed);
    const intent = await tx.paymentIntent.findUnique({ where: { id: data.paymentIntentId } });
    if (!intent || intent.orderId !== order.id) {
      throw new PaymentOperationError("Yêu cầu thanh toán không thuộc đơn hàng này.");
    }
    if (order.paymentStatus === "NOT_CONFIRMED" && intent.status === "SUPERSEDED") {
      const priorRejection = await tx.paymentAuditEvent.findFirst({
        where: { eventType: "PAYMENT_REJECTED", paymentIntentId: intent.id },
        select: { id: true },
      });
      if (priorRejection) return { unchanged: true as const, mutation: null, version: order.version };
    }
    if (order.version !== data.version) {
      throw new PaymentOperationError("Đơn hàng vừa được cập nhật. Vui lòng tải lại trước khi từ chối.");
    }
    if (order.paymentStatus !== "AWAIT_APPROVAL") {
      throw new PaymentOperationError("Thanh toán không còn ở trạng thái chờ kiểm tra.");
    }
    if (intent.status !== "ACTIVE") {
      throw new PaymentOperationError("Yêu cầu thanh toán không còn hiệu lực.");
    }
    const now = new Date();
    const cases = await tx.paymentReviewCase.findMany({
      where: { paymentIntentId: intent.id, status: "OPEN" },
      select: { bankTransactionId: true },
    });
    await tx.paymentReviewCase.updateMany({
      where: { paymentIntentId: intent.id, status: "OPEN" },
      data: {
        status: "RESOLVED",
        resolution: "REJECTED",
        resolutionNote: data.note,
        resolvedById: actor.id,
        resolvedAt: now,
      },
    });
    if (cases.length > 0) {
      await tx.bankTransaction.updateMany({
        where: {
          id: { in: cases.map((review) => review.bankTransactionId) },
          allocations: { none: { releasedAt: null } },
          reviewCases: { none: { status: "OPEN" } },
        },
        data: { status: "IGNORED" },
      });
    }
    let replacementIntent;
    try {
      replacementIntent = await rotatePaymentIntent(tx, {
        orderId: order.id,
        orderCode: order.orderCode,
        amount: intent.expectedAmount,
        actor: { id: actor.id, name: actor.name },
        now,
      });
    } catch (error) {
      if (error instanceof PaymentConfigurationError) {
        throw new PaymentOperationError("Chưa có tài khoản ngân hàng mặc định đang hoạt động để tạo yêu cầu thanh toán mới.");
      }
      throw error;
    }
    await tx.order.update({
      where: { id: order.id },
      data: { paymentStatus: "NOT_CONFIRMED", version: { increment: 1 } },
    });
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        fromPayment: order.paymentStatus,
        toPayment: "NOT_CONFIRMED",
        note: `Từ chối xác nhận thanh toán — ${data.note}`,
        changedById: actor.id,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
      },
      select: { id: true },
    });
    await tx.paymentAuditEvent.create({
      data: {
        eventType: "PAYMENT_REJECTED",
        orderId: order.id,
        paymentIntentId: intent.id,
        actorType: "USER",
        actorId: actor.id,
        actorDisplay: actor.name,
        decisionSource: "SYSTEM",
        metadata: { note: data.note },
      },
    });
    const notificationBatch = await prepareOrderNotifications(tx, [paymentNotificationDraft(order, actor, log.id, "NOT_CONFIRMED")]);
    return {
      unchanged: false as const,
      version: order.version + 1,
      mutation: {
        orderId: order.id,
        orderCode: order.orderCode,
        createdById: order.createdById,
        logId: log.id,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: order.version + 1,
        publicPaymentId: replacementIntent.publicId,
        previousPublicPaymentId: intent.publicId,
      },
    };
  });
  if (committed.mutation) {
    publishCommittedOrderMutation(actor, committed.mutation);
    publishCommittedPublicPaymentSignal({
      publicPaymentId: committed.mutation.publicPaymentId,
      publicStatus: "NOT_CONFIRMED",
      updatedAt: new Date().toISOString(),
      evidenceSubmitted: false,
    });
    if (committed.mutation.previousPublicPaymentId !== committed.mutation.publicPaymentId) {
      publishCommittedPublicPaymentSignal({
        publicPaymentId: committed.mutation.previousPublicPaymentId,
        publicStatus: "NOT_CONFIRMED",
        updatedAt: new Date().toISOString(),
        evidenceSubmitted: false,
      });
    }
  }
  return { success: true as const, unchanged: committed.unchanged, version: committed.version };
}

export async function reconcileBankTransaction(input: unknown) {
  const data = reconcileSchema.parse(input);
  const actor = await requireActor();
  const transactionId = BigInt(data.transactionId);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "bank_transactions" WHERE "id" = ${transactionId} FOR UPDATE`;
    const transaction = await tx.bankTransaction.findUnique({
      where: { id: transactionId },
      include: {
        allocations: {
          where: { releasedAt: null },
          include: { paymentIntent: { include: { order: true } } },
        },
      },
    });
    if (!transaction) throw new PaymentOperationError("Không tìm thấy giao dịch ngân hàng.");
    const allocation = transaction.allocations[0];
    if (!allocation) throw new PaymentOperationError("Giao dịch chưa được phân bổ cho đơn hàng.");
    const authorization = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.TRANSACTION_RECONCILE, allocation.paymentIntent.order);
    assertAuthorized(authorization.allowed);
    if (transaction.reconciliationStatus === data.status) return;
    const now = new Date();
    await tx.bankTransaction.update({
      where: { id: transaction.id },
      data: {
        reconciliationStatus: data.status,
        reconciledAt: now,
        reconciliationNote: data.note?.trim() || null,
        ...(data.status === "DISPUTED" ? { status: "DISPUTED" } : {}),
      },
    });
    await tx.paymentAuditEvent.create({
      data: {
        eventType: data.status === "RECONCILED" ? "PAYMENT_RECONCILED" : "PAYMENT_DISPUTED",
        orderId: allocation.paymentIntent.orderId,
        paymentIntentId: allocation.paymentIntentId,
        bankTransactionId: transaction.id,
        actorType: "USER",
        actorId: actor.id,
        actorDisplay: actor.name,
        decisionSource: "SYSTEM",
        metadata: { note: data.note?.trim() || null },
      },
    });
  });
  return { success: true as const };
}

export async function linkReviewCaseToOrder(input: unknown) {
  const data = linkReviewSchema.parse(input);
  const actor = await requireActor();
  const reviewCaseId = BigInt(data.reviewCaseId);
  const committed = await prisma.$transaction(async (tx) => {
    const candidateOrder = await tx.order.findFirst({
      where: { AND: [{ orderCode: data.orderCode }, buildOrderVisibilityWhere(actor, "detail")] },
      select: { id: true },
    });
    if (!candidateOrder) throw new PaymentOperationError("Không tìm thấy đơn hàng hoặc bạn không có quyền truy cập.");
    await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${candidateOrder.id} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: candidateOrder.id } });
    if (!order) throw new PaymentOperationError("Không tìm thấy đơn hàng.");
    const authorization = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.REVIEW_CASE_LINK, order);
    assertAuthorized(authorization.allowed);
    if (order.orderStatus === "CANCELLED" || order.paymentStatus === "PAID" || order.paymentStatus === "CASH") {
      throw new PaymentOperationError("Đơn hàng này không thể nhận thêm giao dịch để kiểm tra.");
    }
    const intent = await tx.paymentIntent.findFirst({ where: { orderId: order.id, status: "ACTIVE" } });
    if (!intent) throw new PaymentOperationError("Đơn hàng không có yêu cầu thanh toán đang hoạt động.");
    await tx.$queryRaw`SELECT "id" FROM "payment_intents" WHERE "id" = ${intent.id} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "payment_review_cases" WHERE "id" = ${reviewCaseId} FOR UPDATE`;
    const review = await tx.paymentReviewCase.findUnique({ where: { id: reviewCaseId } });
    if (!review || review.status !== "OPEN") {
      throw new PaymentOperationError("Trường hợp cần kiểm tra không còn khả dụng.");
    }
    if (review.orderId === order.id && review.paymentIntentId === intent.id) {
      return { unchanged: true as const, version: order.version, mutation: null };
    }
    if (review.orderId !== null || review.paymentIntentId !== null) {
      throw new PaymentOperationError("Giao dịch này đã được liên kết với một đơn hàng khác.");
    }
    await tx.paymentReviewCase.update({
      where: { id: review.id },
      data: {
        orderId: order.id,
        paymentIntentId: intent.id,
        candidateCode: intent.paymentCode,
        resolutionNote: data.note,
      },
    });
    const shouldAwait = !["AWAIT_APPROVAL", "PAID", "CASH"].includes(order.paymentStatus);
    if (shouldAwait) {
      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: "AWAIT_APPROVAL", version: { increment: 1 } },
      });
    }
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        fromPayment: order.paymentStatus,
        toPayment: shouldAwait ? "AWAIT_APPROVAL" : order.paymentStatus,
        note: `Liên kết giao dịch cần kiểm tra với đơn — ${data.note}`,
        changedById: actor.id,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
      },
      select: { id: true },
    });
    await tx.paymentAuditEvent.create({
      data: {
        eventType: "PAYMENT_REVIEW_LINKED",
        orderId: order.id,
        paymentIntentId: intent.id,
        bankTransactionId: review.bankTransactionId,
        actorType: "USER",
        actorId: actor.id,
        actorDisplay: actor.name,
        decisionSource: "MANUAL_TRANSACTION",
        reason: review.reason,
        metadata: { note: data.note, originalCandidateCode: review.candidateCode },
      },
    });
    const notificationBatch = await prepareOrderNotifications(tx, [
      paymentNotificationDraft(order, actor, log.id, "AWAIT_APPROVAL"),
    ]);
    return {
      unchanged: false as const,
      version: order.version + (shouldAwait ? 1 : 0),
      mutation: {
        orderId: order.id,
        orderCode: order.orderCode,
        createdById: order.createdById,
        logId: log.id,
        typeNotification: TypeNotification.PAYMENT_ACTIVITY,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: order.version + (shouldAwait ? 1 : 0),
        publicPaymentId: intent.publicId,
      },
    };
  });
  if (committed.mutation) {
    publishCommittedOrderMutation(actor, committed.mutation);
    publishCommittedPublicPaymentSignal({
      publicPaymentId: committed.mutation.publicPaymentId,
      publicStatus: "AWAIT_APPROVAL",
      updatedAt: new Date().toISOString(),
      evidenceSubmitted: false,
    });
  }
  return { success: true as const, unchanged: committed.unchanged, version: committed.version };
}
