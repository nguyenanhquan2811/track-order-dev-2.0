import "server-only";

import { PaymentStatus, PhotoType, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors, orderResult } from "../../domain/types";
import { isValidPaymentTransition } from "../../domain/paymentStateMachine";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { PERMISSIONS } from "@/permissions/registry";
import { lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import {
  closeActivePaymentIntent,
  createPaymentIntent,
} from "@/modules/payments/application/intentLifecycle";
import { publishCommittedPublicPaymentSignal, type PublicPaymentSignal } from "@/modules/payments/publicRealtime";
import { runOrderOperation } from "../runOrderOperation";

const UpdatePaymentSchema = z.object({
  orderId: z.number().int().positive(),
  toPayment: z.nativeEnum(PaymentStatus),
  version: z.number().int().nonnegative(),
  expectedPaymentStatus: z.nativeEnum(PaymentStatus).optional(),
  note: z.string().trim().max(1000).optional().nullable(),
});

export async function updatePaymentCommand(input: unknown) {
  return runOrderOperation("order.updatePayment", async () => {
    const parsed = UpdatePaymentSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
    const data = parsed.data;
    const actor = await requireActor();

    const committedResult = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) return orderResult.failure(orderErrors.notFound());

    const approvalFlow = order.paymentStatus === PaymentStatus.AWAIT_APPROVAL &&
      (data.toPayment === PaymentStatus.PAID || data.toPayment === PaymentStatus.NOT_CONFIRMED);
    const authorization = authorizeOrderCommand(
      actor,
      approvalFlow ? PERMISSIONS.PAYMENT.APPROVE : PERMISSIONS.PAYMENT.UPDATE,
      order,
    );
    if (!authorization.allowed) return orderResult.failure(orderErrors.forbidden());
    if (order.paymentStatus === data.toPayment) {
      return orderResult.success({ version: order.version, mutation: null, unchanged: true as const });
    }

    const versionResult = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches:
        data.expectedPaymentStatus !== undefined &&
        order.paymentStatus === data.expectedPaymentStatus,
    });
    if (!versionResult.success) return versionResult;
    const effectiveVersion = versionResult.data;

    if (!isValidPaymentTransition(order.paymentStatus, data.toPayment)) {
      return orderResult.failure(orderErrors.invalidPaymentTransition());
    }
    if (
      data.toPayment === PaymentStatus.AWAIT_APPROVAL ||
      data.toPayment === PaymentStatus.PAID
    ) {
      const paymentIntent = await tx.paymentIntent.findFirst({
        where: { orderId: order.id },
        select: { id: true },
      });
      if (paymentIntent) return orderResult.failure(orderErrors.paymentWorkflowRequired());
    }
    if (data.toPayment === PaymentStatus.PAID && order.paymentStatus !== PaymentStatus.AWAIT_APPROVAL) {
      return orderResult.failure(orderErrors.paymentApprovalRequired());
    }
    if (data.toPayment === PaymentStatus.PAID) {
      const proof = await tx.deliveryPhoto.findFirst({
        where: { orderId: order.id, photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT },
        select: { id: true },
      });
      if (!proof) return orderResult.failure(orderErrors.paymentProofRequired());
    }

    if (order.paymentStatus === PaymentStatus.CASH && data.toPayment !== PaymentStatus.CASH && order.totalAmount === null) {
      return orderResult.failure(orderErrors.paymentAmountRequired());
    }

    // Mutation đầu tiên để conflict không commit thay đổi payment intent.
    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: { paymentStatus: data.toPayment, version: { increment: 1 } },
    });
    if (update.count === 0) return orderResult.failure(orderErrors.versionConflict());

    const publicPaymentSignals: PublicPaymentSignal[] = [];
    if (order.paymentStatus === PaymentStatus.CASH && data.toPayment !== PaymentStatus.CASH) {
      if (order.totalAmount === null) return orderResult.failure(orderErrors.paymentAmountRequired());
      const previousIntent = await tx.paymentIntent.findFirst({
        where: { orderId: order.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { publicId: true },
      });
      const newIntent = await createPaymentIntent(tx, {
        orderId: order.id,
        orderCode: order.orderCode,
        amount: order.totalAmount,
        actor: { id: actor.id, name: actor.name },
        eventType: "INTENT_REACTIVATED",
      });
      for (const publicPaymentId of new Set([
        previousIntent?.publicId,
        newIntent.publicId,
      ].filter((value): value is string => Boolean(value)))) {
        publicPaymentSignals.push({
          publicPaymentId,
          publicStatus: "NOT_CONFIRMED",
          updatedAt: new Date().toISOString(),
          evidenceSubmitted: false,
        });
      }
    }

    if (data.toPayment === PaymentStatus.CASH) {
      const closedIntent = await closeActivePaymentIntent(tx, {
        orderId: order.id,
        status: "CANCELLED",
        actor: { id: actor.id, name: actor.name },
        eventType: "INTENT_CANCELLED_CASH",
      });
      if (closedIntent) {
        publicPaymentSignals.push({
          publicPaymentId: closedIntent.publicId,
          publicStatus: "CASH",
          updatedAt: new Date().toISOString(),
          evidenceSubmitted: false,
        });
      }
    } else if (data.toPayment === PaymentStatus.PAID) {
      await closeActivePaymentIntent(tx, {
        orderId: order.id,
        status: "PAID",
        actor: { id: actor.id, name: actor.name },
        eventType: "INTENT_PAID_MANUAL_LEGACY",
      });
    }

    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        fromPayment: order.paymentStatus,
        toPayment: data.toPayment,
        note: data.note,
        changedById: actor.id,
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
      },
      select: { id: true },
    });
    const eventDrafts = deriveOrderNotificationEvents({
      order,
      input: { orderId: order.id, toStatus: order.orderStatus, toPayment: data.toPayment, note: data.note },
      changes: {
        statusChanged: false,
        paymentChanged: true,
        deliveryInfoChanged: false,
        deliveryPersonChanged: false,
      },
      actor: { id: actor.id, name: actor.name },
      logId: log.id,
    });
    const notificationBatch = await prepareOrderNotifications(tx, eventDrafts);

    return orderResult.success({
      version: order.version + 1,
      unchanged: false as const,
      mutation: {
        orderId: order.id,
        orderCode: order.orderCode,
        createdById: order.createdById,
        logId: log.id,
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: order.version + 1,
        publicPaymentSignals,
      },
    });
  });

    if (!committedResult.success) return committedResult;
    const committed = committedResult.data;
    if (committed.mutation) {
      publishCommittedOrderMutation(actor, committed.mutation);
      committed.mutation.publicPaymentSignals.forEach((signal) => publishCommittedPublicPaymentSignal(signal));
      revalidatePath("/orders");
      revalidatePath(`/orders/${data.orderId}`);
    }
    return orderResult.success(
      { unchanged: committed.unchanged, version: committed.version },
      committed.unchanged ? "Trạng thái thanh toán không thay đổi." : "Cập nhật thanh toán thành công.",
    );
  });
}
