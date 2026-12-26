import "server-only";

import {
  OrderComplaintLogAction,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderStatus,
  PaymentStatus,
  Prisma,
  TypeNotification,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { NOTIFICATION_EVENT_CODES } from "@/modules/notifications/catalog";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import type { PreparedNotificationBatch } from "@/modules/notifications/types";
import { publishCommittedOrderMutation, type CommittedOrderMutation } from "@/modules/orders/application/commands/mutationSupport";
import { lockOrderForMutation } from "@/modules/orders/application/commands/orderMutationConcurrency";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import {
  canAcceptComplaintReview,
  canAutoResolveComplaintByDelivery,
  canCancelComplaint,
  canCreateComplaintOnRootOrder,
  canDecideComplaint,
  canResolveComplaintManually,
  canReturnComplaintToReview,
  canUpdateComplaintContent,
  formatComplaintCode,
  formatComplaintOrderCode,
  validateComplaintDecision,
} from "../../domain/complaintStateMachine";
import { COMPLAINT_RESOLUTION_LABELS, summarizeComplaintDecision } from "../../domain/labels";
import {
  acceptComplaintSchema,
  cancelComplaintSchema,
  complaintErrors,
  createComplaintSchema,
  decideComplaintSchema,
  resolveComplaintSchema,
  returnComplaintToReviewSchema,
  updateComplaintSchema,
  type ComplaintOperationResult,
} from "../../schema";
import { buildComplaintNotificationEvent } from "../events";

const COMPLAINT_TX_OPTIONS = { maxWait: 5_000, timeout: 15_000 } as const;

async function lockComplaintForMutation(tx: Prisma.TransactionClient, complaintId: number) {
  await tx.$queryRaw`SELECT id FROM "order_complaints" WHERE id = ${complaintId} FOR UPDATE`;
  return tx.orderComplaint.findUnique({
    where: { id: complaintId },
    include: {
      order: {
        select: {
          id: true,
          orderCode: true,
          customerName: true,
          orderType: true,
          orderDelivery: true,
          orderStatus: true,
          deliveryAddress: true,
          deliveryPersonId: true,
          createdById: true,
          parentOrderId: true,
        },
      },
      replacementOrder: {
        select: {
          id: true,
          orderCode: true,
          orderStatus: true,
          deliveryPersonId: true,
          version: true,
        },
      },
    },
  });
}

function buildMutationPayload(params: {
  orderId: number;
  orderCode: string;
  createdById: number;
  version: number;
  batch: PreparedNotificationBatch;
  typeNotification?: TypeNotification;
  logId?: number;
}): CommittedOrderMutation {
  return {
    orderId: params.orderId,
    orderCode: params.orderCode,
    createdById: params.createdById,
    logId: params.logId,
    typeNotification: params.typeNotification ?? TypeNotification.COMPLAINT_ACTIVITY,
    recipients: params.batch.recipients,
    pushDeliveryIds: params.batch.pushDeliveryIds,
    version: params.version,
  };
}

function revalidateComplaintPaths(rootOrderId: number, complaintId: number, replacementOrderId?: number | null) {
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/orders");
  revalidatePath("/complaints");
  revalidatePath(`/orders/${rootOrderId}`);
  revalidatePath(`/orders/${rootOrderId}/complaints/${complaintId}`);
  if (replacementOrderId) {
    revalidatePath(`/orders/${replacementOrderId}`);
  }
}

function handleCommandError<T>(context: string, error: unknown): ComplaintOperationResult<T> {
  if (error instanceof AuthorizationError) {
    return error.code === "UNAUTHENTICATED"
      ? complaintErrors.unauthenticated()
      : complaintErrors.forbidden();
  }
  logger.error("Unexpected complaint command failure", {
    context,
    prismaCode: error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined,
    errorType: error instanceof Error ? error.name : "UnknownError",
  });
  return complaintErrors.operationFailed();
}

export async function createComplaintCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ complaintId: number; code: string; rootOrderId: number }>> {
  const parsed = createComplaintSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message);
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const committed = await prisma.$transaction(async (tx) => {
      const requestedOrder = await tx.order.findUnique({
        where: { id: data.orderId },
        select: { id: true, parentOrderId: true },
      });
      if (!requestedOrder) return complaintErrors.notFound("Không tìm thấy đơn hàng.");
      // Luôn quy về đơn gốc để tránh lồng BH12345-KN1-KN1.
      const rootOrderId = requestedOrder.parentOrderId ?? requestedOrder.id;
      const rootOrder = await lockOrderForMutation(tx, rootOrderId);
      if (!rootOrder) return complaintErrors.notFound("Không tìm thấy đơn hàng gốc.");

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CREATE, {
        createdById: rootOrder.createdById,
        deliveryPersonId: rootOrder.deliveryPersonId,
      });
      if (!auth.allowed) return complaintErrors.forbidden();

      if (!canCreateComplaintOnRootOrder(rootOrder)) {
        return complaintErrors.invalidTransition("Chỉ có thể tạo khiếu nại khi đơn hàng gốc đã giao thành công.");
      }

      const lastComplaint = await tx.orderComplaint.findFirst({
        where: { orderId: rootOrder.id },
        orderBy: { sequence: "desc" },
        select: { sequence: true },
      });
      const sequence = (lastComplaint?.sequence ?? 0) + 1;
      const code = formatComplaintCode(sequence);

      const complaint = await tx.orderComplaint.create({
        data: {
          orderId: rootOrder.id,
          sequence,
          code,
          status: OrderComplaintStatus.CREATED,
          note: data.note,
          createdById: actor.id,
        },
        select: { id: true, code: true },
      });

      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.CREATED,
          toStatus: OrderComplaintStatus.CREATED,
          note: data.note,
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_CREATED,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: OrderComplaintStatus.CREATED,
          rootOrderId: rootOrder.id,
          rootOrderCode: rootOrder.orderCode,
          orderCreatorId: rootOrder.createdById,
          changeNote: data.note,
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      return {
        success: true as const,
        data: {
          complaintId: complaint.id,
          code: complaint.code,
          rootOrderId: rootOrder.id,
          mutation: buildMutationPayload({
            orderId: rootOrder.id,
            orderCode: rootOrder.orderCode,
            createdById: rootOrder.createdById,
            version: rootOrder.version,
            batch,
          }),
        },
      };
    }, COMPLAINT_TX_OPTIONS);

    if (!committed.success) return committed;
    publishCommittedOrderMutation(actor, committed.data.mutation);
    revalidateComplaintPaths(committed.data.rootOrderId, committed.data.complaintId);
    return {
      success: true,
      data: {
        complaintId: committed.data.complaintId,
        code: committed.data.code,
        rootOrderId: committed.data.rootOrderId,
      },
      message: `Đã tạo phiếu khiếu nại ${committed.data.code}.`,
    };
  } catch (error) {
    return handleCommandError("complaint.create", error);
  }
}

export async function updateComplaintCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ version: number }>> {
  const parsed = updateComplaintSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message);
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const committed = await prisma.$transaction(async (tx) => {
      const complaint = await lockComplaintForMutation(tx, data.complaintId);
      if (!complaint) return complaintErrors.notFound();

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.UPDATE, {
        createdById: complaint.order.createdById,
        deliveryPersonId: complaint.order.deliveryPersonId,
      });
      if (!auth.allowed) return complaintErrors.forbidden();

      if (complaint.version !== data.version) return complaintErrors.versionConflict();
      if (!canUpdateComplaintContent(complaint.status)) {
        return complaintErrors.invalidTransition("Phiếu khiếu nại đã đóng, không thể chỉnh sửa nội dung.");
      }
      if (complaint.note === data.note) {
        return { success: true as const, data: { version: complaint.version, rootOrderId: complaint.orderId, unchanged: true as const, mutation: null } };
      }

      const updated = await tx.orderComplaint.updateMany({
        where: { id: complaint.id, version: data.version },
        data: { note: data.note, version: { increment: 1 } },
      });
      if (updated.count !== 1) return complaintErrors.versionConflict();

      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.CONTENT_UPDATED,
          fromStatus: complaint.status,
          toStatus: complaint.status,
          note: data.note,
          metadata: { previousNote: complaint.note, nextNote: data.note },
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_UPDATED,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: complaint.status,
          complaintResolution: complaint.resolution,
          rootOrderId: complaint.order.id,
          rootOrderCode: complaint.order.orderCode,
          orderCreatorId: complaint.order.createdById,
          changeNote: data.note,
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      return {
        success: true as const,
        data: {
          version: complaint.version + 1,
          rootOrderId: complaint.order.id,
          unchanged: false as const,
          mutation: buildMutationPayload({
            orderId: complaint.order.id,
            orderCode: complaint.order.orderCode,
            createdById: complaint.order.createdById,
            version: complaint.version + 1,
            batch,
          }),
        },
      };
    }, COMPLAINT_TX_OPTIONS);

    if (!committed.success) return committed;
    if (committed.data.mutation) publishCommittedOrderMutation(actor, committed.data.mutation);
    revalidateComplaintPaths(committed.data.rootOrderId, data.complaintId);
    return {
      success: true,
      data: { version: committed.data.version },
      message: committed.data.unchanged ? "Không có thay đổi nội dung." : "Đã cập nhật thông tin phiếu khiếu nại.",
    };
  } catch (error) {
    return handleCommandError("complaint.update", error);
  }
}

export async function acceptComplaintCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ version: number }>> {
  const parsed = acceptComplaintSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message);
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const committed = await prisma.$transaction(async (tx) => {
      const complaint = await lockComplaintForMutation(tx, data.complaintId);
      if (!complaint) return complaintErrors.notFound();

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.REVIEW, undefined);
      if (!auth.allowed) return complaintErrors.forbidden();

      if (complaint.version !== data.version) return complaintErrors.versionConflict();
      if (!canAcceptComplaintReview(complaint.status)) {
        return complaintErrors.invalidTransition("Chỉ có thể tiếp nhận kiểm tra khi phiếu ở trạng thái Đã tạo khiếu nại.");
      }

      const updated = await tx.orderComplaint.updateMany({
        where: { id: complaint.id, version: data.version, status: OrderComplaintStatus.CREATED },
        data: { status: OrderComplaintStatus.INVESTIGATING, version: { increment: 1 } },
      });
      if (updated.count !== 1) return complaintErrors.versionConflict();

      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.STATUS_CHANGED,
          fromStatus: OrderComplaintStatus.CREATED,
          toStatus: OrderComplaintStatus.INVESTIGATING,
          note: data.note?.trim() || "Kho đã tiếp nhận phiếu khiếu nại để kiểm tra.",
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_INVESTIGATING,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: OrderComplaintStatus.INVESTIGATING,
          rootOrderId: complaint.order.id,
          rootOrderCode: complaint.order.orderCode,
          orderCreatorId: complaint.order.createdById,
          changeNote: data.note?.trim() || null,
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      return {
        success: true as const,
        data: {
          version: complaint.version + 1,
          rootOrderId: complaint.order.id,
          mutation: buildMutationPayload({
            orderId: complaint.order.id,
            orderCode: complaint.order.orderCode,
            createdById: complaint.order.createdById,
            version: complaint.version + 1,
            batch,
          }),
        },
      };
    }, COMPLAINT_TX_OPTIONS);

    if (!committed.success) return committed;
    publishCommittedOrderMutation(actor, committed.data.mutation);
    revalidateComplaintPaths(committed.data.rootOrderId, data.complaintId);
    return {
      success: true,
      data: { version: committed.data.version },
      message: "Đã tiếp nhận kiểm tra khiếu nại.",
    };
  } catch (error) {
    return handleCommandError("complaint.accept", error);
  }
}

export async function decideComplaintCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ version: number; status: OrderComplaintStatus; replacementOrderId: number | null; replacementOrderCode: string | null }>> {
  const parsed = decideComplaintSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message);
  }
  const data = parsed.data;
  const decision = validateComplaintDecision({
    verdict: data.verdict,
    issueType: data.issueType,
    resolution: data.resolution,
  });
  if (!decision.ok) {
    return complaintErrors.invalidInput(decision.message);
  }

  try {
    const actor = await requireActor();
    const now = new Date();
    const committed = await prisma.$transaction(async (tx) => {
      const complaint = await lockComplaintForMutation(tx, data.complaintId);
      if (!complaint) return complaintErrors.notFound();

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.REVIEW, undefined);
      if (!auth.allowed) return complaintErrors.forbidden();

      if (complaint.version !== data.version) return complaintErrors.versionConflict();
      if (!canDecideComplaint(complaint.status)) {
        return complaintErrors.invalidTransition("Chỉ có thể chốt hướng xử lý khi phiếu đang ở trạng thái Đang kiểm tra.");
      }

      if (decision.spawnsReplacementOrder && complaint.replacementOrderId !== null) {
        return complaintErrors.invalidTransition("Phiếu khiếu nại này đã sinh đơn bù/đổi trước đó.");
      }

      const decisionSummary = summarizeComplaintDecision({
        verdict: data.verdict,
        issueType: data.issueType,
        resolution: data.resolution,
      }) ?? COMPLAINT_RESOLUTION_LABELS[data.resolution];

      let replacementOrder: { id: number; orderCode: string; version: number } | null = null;
      const mutations: CommittedOrderMutation[] = [];

      if (decision.spawnsReplacementOrder) {
        const orderType = data.replacementOrderType ?? complaint.order.orderType;
        const orderDelivery = data.replacementOrderDelivery ?? complaint.order.orderDelivery;
        const slaDeadline = await calculateSlaDeadline(now, orderType);
        const childCode = formatComplaintOrderCode(complaint.order.orderCode, complaint.sequence);
        const resolutionLabel = COMPLAINT_RESOLUTION_LABELS[data.resolution];
        const salesNote = `[${resolutionLabel} · ${complaint.code}] ${complaint.note}`.slice(0, 1000);

        const createdChild = await tx.order.create({
          data: {
            orderCode: childCode,
            customerName: complaint.order.customerName,
            orderType,
            orderDelivery,
            deliveryAddress: complaint.order.deliveryAddress,
            salesNote,
            orderStatus: OrderStatus.PREPARED,
            paymentStatus: PaymentStatus.NOT_CONFIRMED,
            totalAmount: null,
            vehicleInfo: null,
            deliveryPersonId: null,
            createdById: complaint.order.createdById,
            parentOrderId: complaint.order.id,
            slaDeadline,
            createdAt: now,
          },
          select: { id: true, orderCode: true, version: true },
        });
        replacementOrder = createdChild;

        const childLog = await tx.orderStatusLog.create({
          data: {
            orderId: createdChild.id,
            fromStatus: null,
            toStatus: OrderStatus.PREPARED,
            fromPayment: null,
            toPayment: PaymentStatus.NOT_CONFIRMED,
            note: `Sinh tự động từ phiếu khiếu nại ${complaint.code} (${resolutionLabel}): ${data.resolutionNote}`,
            changedById: actor.id,
            typeNotification: TypeNotification.CREATE_ORDER,
          },
          select: { id: true },
        });

        const updated = await tx.orderComplaint.updateMany({
          where: { id: complaint.id, version: data.version, status: OrderComplaintStatus.INVESTIGATING },
          data: {
            status: OrderComplaintStatus.PROCESSING,
            verdict: data.verdict,
            issueType: data.issueType,
            resolution: data.resolution,
            resolutionNote: data.resolutionNote,
            replacementOrderId: createdChild.id,
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) return complaintErrors.versionConflict();

        await tx.orderComplaintLog.createMany({
          data: [
            {
              complaintId: complaint.id,
              action: OrderComplaintLogAction.DECISION_RECORDED,
              fromStatus: OrderComplaintStatus.INVESTIGATING,
              toStatus: OrderComplaintStatus.PROCESSING,
              fromResolution: complaint.resolution,
              toResolution: data.resolution,
              note: `${decisionSummary}. ${data.resolutionNote}`,
              actorId: actor.id,
            },
            {
              complaintId: complaint.id,
              action: OrderComplaintLogAction.CHILD_ORDER_CREATED,
              fromStatus: OrderComplaintStatus.PROCESSING,
              toStatus: OrderComplaintStatus.PROCESSING,
              toResolution: data.resolution,
              note: `Đã xác nhận ${resolutionLabel.toLowerCase()}, đã tạo đơn ${createdChild.orderCode} ở trạng thái Đã soạn cho điều phối và giao hàng.`,
              metadata: { replacementOrderId: createdChild.id, replacementOrderCode: createdChild.orderCode },
              actorId: actor.id,
            },
          ],
        });

        const batch = await prepareOrderNotifications(tx, [
          buildComplaintNotificationEvent({
            eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_PROCESSING,
            complaintId: complaint.id,
            complaintCode: complaint.code,
            complaintStatus: OrderComplaintStatus.PROCESSING,
            complaintResolution: data.resolution,
            rootOrderId: complaint.order.id,
            rootOrderCode: complaint.order.orderCode,
            targetOrderId: createdChild.id,
            targetOrderCode: createdChild.orderCode,
            orderCreatorId: complaint.order.createdById,
            currentDeliveryPersonId: null,
            toStatus: OrderStatus.PREPARED,
            changeNote: data.resolutionNote,
            hasReplacementOrder: true,
            actor: { id: actor.id, name: actor.name },
          }),
        ]);
        mutations.push(buildMutationPayload({
          orderId: createdChild.id,
          orderCode: createdChild.orderCode,
          createdById: complaint.order.createdById,
          version: createdChild.version,
          typeNotification: TypeNotification.CREATE_ORDER,
          logId: childLog.id,
          batch,
        }));
        mutations.push({
          orderId: complaint.order.id,
          orderCode: complaint.order.orderCode,
          createdById: complaint.order.createdById,
          logId: undefined,
          typeNotification: TypeNotification.COMPLAINT_ACTIVITY,
          recipients: [],
          pushDeliveryIds: [],
          version: complaint.version + 1,
        });
      } else {
        const updated = await tx.orderComplaint.updateMany({
          where: { id: complaint.id, version: data.version, status: OrderComplaintStatus.INVESTIGATING },
          data: {
            status: OrderComplaintStatus.INFORMED,
            verdict: data.verdict,
            issueType: data.issueType,
            resolution: data.resolution,
            resolutionNote: data.resolutionNote,
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) return complaintErrors.versionConflict();

        await tx.orderComplaintLog.create({
          data: {
            complaintId: complaint.id,
            action: OrderComplaintLogAction.DECISION_RECORDED,
            fromStatus: OrderComplaintStatus.INVESTIGATING,
            toStatus: OrderComplaintStatus.INFORMED,
            fromResolution: complaint.resolution,
            toResolution: data.resolution,
            note: `${decisionSummary}. ${data.resolutionNote}`,
            actorId: actor.id,
          },
        });

        const batch = await prepareOrderNotifications(tx, [
          buildComplaintNotificationEvent({
            eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_INFORMED,
            complaintId: complaint.id,
            complaintCode: complaint.code,
            complaintStatus: OrderComplaintStatus.INFORMED,
            complaintResolution: data.resolution,
            rootOrderId: complaint.order.id,
            rootOrderCode: complaint.order.orderCode,
            orderCreatorId: complaint.order.createdById,
            changeNote: `${decisionSummary}: ${data.resolutionNote}`,
            actor: { id: actor.id, name: actor.name },
          }),
        ]);
        mutations.push(buildMutationPayload({
          orderId: complaint.order.id,
          orderCode: complaint.order.orderCode,
          createdById: complaint.order.createdById,
          version: complaint.version + 1,
          batch,
        }));
      }

      return {
        success: true as const,
        data: {
          version: complaint.version + 1,
          status: decision.nextStatus,
          replacementOrderId: replacementOrder?.id ?? null,
          replacementOrderCode: replacementOrder?.orderCode ?? null,
          rootOrderId: complaint.order.id,
          mutations,
        },
      };
    }, COMPLAINT_TX_OPTIONS);

    if (!committed.success) return committed;
    for (const mutation of committed.data.mutations) {
      publishCommittedOrderMutation(actor, mutation);
    }
    revalidateComplaintPaths(
      committed.data.rootOrderId,
      data.complaintId,
      committed.data.replacementOrderId,
    );
    return {
      success: true,
      data: {
        version: committed.data.version,
        status: committed.data.status,
        replacementOrderId: committed.data.replacementOrderId,
        replacementOrderCode: committed.data.replacementOrderCode,
      },
      message: committed.data.replacementOrderCode
        ? `Đã xác nhận xử lý và tạo đơn ${committed.data.replacementOrderCode} ở trạng thái Đã soạn.`
        : "Đã ghi nhận kết luận và thông báo cho Sales.",
    };
  } catch (error) {
    return handleCommandError("complaint.decide", error);
  }
}

export async function returnComplaintToReviewCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ version: number }>> {
  const parsed = returnComplaintToReviewSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message);
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const committed = await prisma.$transaction(async (tx) => {
      const complaint = await lockComplaintForMutation(tx, data.complaintId);
      if (!complaint) return complaintErrors.notFound();

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CLOSE, {
        createdById: complaint.order.createdById,
        deliveryPersonId: complaint.order.deliveryPersonId,
      });
      if (!auth.allowed) return complaintErrors.forbidden();

      if (complaint.version !== data.version) return complaintErrors.versionConflict();
      if (!canReturnComplaintToReview(complaint.status)) {
        return complaintErrors.invalidTransition("Chỉ có thể chuyển lại kiểm tra khi phiếu ở trạng thái Đã thông tin.");
      }

      const updated = await tx.orderComplaint.updateMany({
        where: { id: complaint.id, version: data.version, status: OrderComplaintStatus.INFORMED },
        data: { status: OrderComplaintStatus.INVESTIGATING, version: { increment: 1 } },
      });
      if (updated.count !== 1) return complaintErrors.versionConflict();

      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.RETURNED_TO_INVESTIGATING,
          fromStatus: OrderComplaintStatus.INFORMED,
          toStatus: OrderComplaintStatus.INVESTIGATING,
          fromResolution: complaint.resolution,
          note: data.note,
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_RETURNED_TO_REVIEW,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: OrderComplaintStatus.INVESTIGATING,
          complaintResolution: complaint.resolution,
          rootOrderId: complaint.order.id,
          rootOrderCode: complaint.order.orderCode,
          orderCreatorId: complaint.order.createdById,
          changeNote: data.note,
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      return {
        success: true as const,
        data: {
          version: complaint.version + 1,
          rootOrderId: complaint.order.id,
          mutation: buildMutationPayload({
            orderId: complaint.order.id,
            orderCode: complaint.order.orderCode,
            createdById: complaint.order.createdById,
            version: complaint.version + 1,
            batch,
          }),
        },
      };
    }, COMPLAINT_TX_OPTIONS);

    if (!committed.success) return committed;
    publishCommittedOrderMutation(actor, committed.data.mutation);
    revalidateComplaintPaths(committed.data.rootOrderId, data.complaintId);
    return {
      success: true,
      data: { version: committed.data.version },
      message: "Đã chuyển lại phiếu cho Kho kiểm tra.",
    };
  } catch (error) {
    return handleCommandError("complaint.returnToReview", error);
  }
}

export async function resolveComplaintCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ version: number }>> {
  const parsed = resolveComplaintSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message);
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const now = new Date();
    const committed = await prisma.$transaction(async (tx) => {
      const complaint = await lockComplaintForMutation(tx, data.complaintId);
      if (!complaint) return complaintErrors.notFound();

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CLOSE, {
        createdById: complaint.order.createdById,
        deliveryPersonId: complaint.order.deliveryPersonId,
      });
      if (!auth.allowed) return complaintErrors.forbidden();

      if (complaint.version !== data.version) return complaintErrors.versionConflict();
      if (!canResolveComplaintManually(complaint.status)) {
        return complaintErrors.invalidTransition("Chỉ có thể xác nhận đã xử lý khi phiếu ở trạng thái Đã thông tin.");
      }

      const updated = await tx.orderComplaint.updateMany({
        where: { id: complaint.id, version: data.version, status: OrderComplaintStatus.INFORMED },
        data: {
          status: OrderComplaintStatus.RESOLVED,
          resolvedAt: now,
          closedAt: now,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) return complaintErrors.versionConflict();

      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.STATUS_CHANGED,
          fromStatus: OrderComplaintStatus.INFORMED,
          toStatus: OrderComplaintStatus.RESOLVED,
          fromResolution: complaint.resolution,
          toResolution: complaint.resolution,
          note: data.note?.trim() || "Sales xác nhận đã xử lý xong khiếu nại với khách.",
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_RESOLVED,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: OrderComplaintStatus.RESOLVED,
          complaintResolution: complaint.resolution,
          rootOrderId: complaint.order.id,
          rootOrderCode: complaint.order.orderCode,
          orderCreatorId: complaint.order.createdById,
          changeNote: data.note?.trim() || null,
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      return {
        success: true as const,
        data: {
          version: complaint.version + 1,
          rootOrderId: complaint.order.id,
          mutation: buildMutationPayload({
            orderId: complaint.order.id,
            orderCode: complaint.order.orderCode,
            createdById: complaint.order.createdById,
            version: complaint.version + 1,
            batch,
          }),
        },
      };
    }, COMPLAINT_TX_OPTIONS);

    if (!committed.success) return committed;
    publishCommittedOrderMutation(actor, committed.data.mutation);
    revalidateComplaintPaths(committed.data.rootOrderId, data.complaintId);
    return {
      success: true,
      data: { version: committed.data.version },
      message: "Đã xác nhận hoàn tất khiếu nại.",
    };
  } catch (error) {
    return handleCommandError("complaint.resolve", error);
  }
}

export async function cancelComplaintCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ version: number; cancelledChildOrderId: number | null }>> {
  const parsed = cancelComplaintSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message);
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const now = new Date();
    const committed = await prisma.$transaction(async (tx) => {
      // Đọc trước replacementOrderId (không khoá) để luôn khoá theo thứ tự nhất quán:
      // orders (đơn con KN) TRƯỚC -> order_complaints SAU, tránh AB-BA deadlock với
      // transitionOrderStatusCommand (khi tài xế giao đơn KN đồng thời lúc huỷ khiếu nại).
      const preflight = await tx.orderComplaint.findUnique({
        where: { id: data.complaintId },
        select: { replacementOrderId: true },
      });
      if (!preflight) return complaintErrors.notFound();

      let lockedChildOrder: Awaited<ReturnType<typeof lockOrderForMutation>> = null;
      if (preflight.replacementOrderId !== null) {
        lockedChildOrder = await lockOrderForMutation(tx, preflight.replacementOrderId);
      }

      const complaint = await lockComplaintForMutation(tx, data.complaintId);
      if (!complaint) return complaintErrors.notFound();

      if (complaint.replacementOrderId !== preflight.replacementOrderId) {
        return complaintErrors.versionConflict();
      }

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.CANCEL, {
        createdById: complaint.order.createdById,
        deliveryPersonId: complaint.order.deliveryPersonId,
      });
      if (!auth.allowed) return complaintErrors.forbidden();

      if (complaint.version !== data.version) return complaintErrors.versionConflict();

      const cancelCheck = canCancelComplaint(
        complaint.status,
        lockedChildOrder?.orderStatus ?? null,
      );
      if (!cancelCheck.allowed) {
        return complaintErrors.invalidTransition(cancelCheck.reason);
      }

      let cancelledChildOrderId: number | null = null;
      const mutations: CommittedOrderMutation[] = [];

      if (lockedChildOrder && lockedChildOrder.orderStatus !== OrderStatus.CANCELLED) {
        const childUpdated = await tx.order.updateMany({
          where: { id: lockedChildOrder.id, version: lockedChildOrder.version },
          data: { orderStatus: OrderStatus.CANCELLED, version: { increment: 1 } },
        });
        if (childUpdated.count !== 1) return complaintErrors.versionConflict();

        await tx.orderProductionCase.updateMany({
          where: { orderId: lockedChildOrder.id, closedAt: null },
          data: { closedAt: now, version: { increment: 1 } },
        });

        await tx.orderStatusLog.create({
          data: {
            orderId: lockedChildOrder.id,
            fromStatus: lockedChildOrder.orderStatus,
            toStatus: OrderStatus.CANCELLED,
            fromPayment: lockedChildOrder.paymentStatus,
            toPayment: lockedChildOrder.paymentStatus,
            note: `Tự động huỷ do huỷ phiếu khiếu nại ${complaint.code}: ${data.reason}`,
            changedById: actor.id,
            oldDeliveryPersonId: lockedChildOrder.deliveryPersonId,
            newDeliveryPersonId: lockedChildOrder.deliveryPersonId,
            typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
          },
        });
        cancelledChildOrderId = lockedChildOrder.id;
      }

      const updated = await tx.orderComplaint.updateMany({
        where: { id: complaint.id, version: data.version },
        data: {
          status: OrderComplaintStatus.CANCELLED,
          cancellationReason: data.reason,
          cancelledById: actor.id,
          cancelledAt: now,
          closedAt: now,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) return complaintErrors.versionConflict();

      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.CANCELLED,
          fromStatus: complaint.status,
          toStatus: OrderComplaintStatus.CANCELLED,
          fromResolution: complaint.resolution,
          note: lockedChildOrder
            ? `Huỷ khiếu nại và tự động huỷ đơn ${lockedChildOrder.orderCode}. Lý do: ${data.reason}`
            : `Huỷ khiếu nại. Lý do: ${data.reason}`,
          metadata: lockedChildOrder
            ? { cancelledOrderId: lockedChildOrder.id, cancelledOrderCode: lockedChildOrder.orderCode, previousOrderStatus: lockedChildOrder.orderStatus }
            : undefined,
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_CANCELLED,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: OrderComplaintStatus.CANCELLED,
          complaintResolution: complaint.resolution,
          rootOrderId: complaint.order.id,
          rootOrderCode: complaint.order.orderCode,
          targetOrderId: lockedChildOrder?.id ?? complaint.order.id,
          targetOrderCode: lockedChildOrder?.orderCode ?? complaint.order.orderCode,
          orderCreatorId: complaint.order.createdById,
          currentDeliveryPersonId: lockedChildOrder?.deliveryPersonId ?? null,
          toStatus: lockedChildOrder ? OrderStatus.CANCELLED : null,
          cancellationReason: data.reason,
          changeNote: data.reason,
          hasReplacementOrder: Boolean(lockedChildOrder),
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      mutations.push(buildMutationPayload({
        orderId: lockedChildOrder?.id ?? complaint.order.id,
        orderCode: lockedChildOrder?.orderCode ?? complaint.order.orderCode,
        createdById: complaint.order.createdById,
        version: lockedChildOrder ? lockedChildOrder.version + 1 : complaint.version + 1,
        batch,
      }));

      return {
        success: true as const,
        data: {
          version: complaint.version + 1,
          rootOrderId: complaint.order.id,
          cancelledChildOrderId,
          mutations,
        },
      };
    }, COMPLAINT_TX_OPTIONS);

    if (!committed.success) return committed;
    for (const mutation of committed.data.mutations) {
      publishCommittedOrderMutation(actor, mutation);
    }
    revalidateComplaintPaths(
      committed.data.rootOrderId,
      data.complaintId,
      committed.data.cancelledChildOrderId,
    );
    return {
      success: true,
      data: {
        version: committed.data.version,
        cancelledChildOrderId: committed.data.cancelledChildOrderId,
      },
      message: committed.data.cancelledChildOrderId
        ? "Đã huỷ phiếu khiếu nại và tự động huỷ đơn KN đi kèm."
        : "Đã huỷ phiếu khiếu nại.",
    };
  } catch (error) {
    return handleCommandError("complaint.cancel", error);
  }
}

/**
 * Chạy bên trong cùng transaction khi Giao hàng chuyển đơn con BHxxxxx-KN{n} sang DELIVERED.
 * Tự động đóng phiếu khiếu nại PROCESSING -> RESOLVED và tạo notification event draft.
 */
export async function syncComplaintAutoResolveOnChildDelivery(
  tx: Prisma.TransactionClient,
  params: {
    childOrderId: number;
    childOrderCode: string;
    rootOrderId: number;
    rootOrderCode: string;
    rootCustomerName?: string | null;
    rootDeliveryAddress?: string | null;
    orderCreatorId: number;
    deliveredAt: Date;
    actor: { id: number; name: string };
  },
) {
  const locked = await tx.$queryRaw<Array<{
    id: number;
    code: string;
    status: OrderComplaintStatus;
    resolution: OrderComplaintResolution | null;
    version: number;
  }>>`
    SELECT "id", "code", "status", "resolution", "version"
    FROM "order_complaints"
    WHERE "replacementOrderId" = ${params.childOrderId}
    FOR UPDATE
  `;
  const complaint = locked[0] ?? null;
  if (!complaint || !canAutoResolveComplaintByDelivery(complaint.status)) {
    return { eventDrafts: [], complaintId: null as number | null };
  }

  const note = `Đơn ${params.childOrderCode} đã giao thành công tới khách — phiếu tự động chuyển Đã xử lý.`;
  const updated = await tx.orderComplaint.updateMany({
    where: { id: complaint.id, version: complaint.version, status: OrderComplaintStatus.PROCESSING },
    data: {
      status: OrderComplaintStatus.RESOLVED,
      resolvedAt: params.deliveredAt,
      closedAt: params.deliveredAt,
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) {
    return { eventDrafts: [], complaintId: null as number | null };
  }

  await tx.orderComplaintLog.create({
    data: {
      complaintId: complaint.id,
      action: OrderComplaintLogAction.AUTO_RESOLVED_BY_DELIVERY,
      fromStatus: OrderComplaintStatus.PROCESSING,
      toStatus: OrderComplaintStatus.RESOLVED,
      fromResolution: complaint.resolution,
      toResolution: complaint.resolution,
      note,
      metadata: { replacementOrderId: params.childOrderId, replacementOrderCode: params.childOrderCode },
      actorId: params.actor.id,
    },
  });

  const resolutionLabel = complaint.resolution
    ? COMPLAINT_RESOLUTION_LABELS[complaint.resolution]
    : "Bù/đổi hàng";

  return {
    complaintId: complaint.id,
    eventDrafts: [
      buildComplaintNotificationEvent({
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_RESOLVED,
        complaintId: complaint.id,
        complaintCode: complaint.code,
        complaintStatus: OrderComplaintStatus.RESOLVED,
        complaintResolution: complaint.resolution,
        rootOrderId: params.rootOrderId,
        rootOrderCode: params.rootOrderCode,
        orderCreatorId: params.orderCreatorId,
        changeNote: `Đơn ${params.childOrderCode} (${resolutionLabel}) đã giao thành công.`,
        ...(params.rootCustomerName !== undefined
          ? {
              orderSnapshot: {
                orderCode: params.rootOrderCode,
                customerName: params.rootCustomerName,
                deliveryAddress: params.rootDeliveryAddress ?? null,
                deliveryPersonName: null,
              },
            }
          : {}),
        actor: params.actor,
      }),
    ],
  };
}
