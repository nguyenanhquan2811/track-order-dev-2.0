import "server-only";

import { TypeNotification } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { buildOrderDeletedEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { PERMISSIONS } from "@/permissions/registry";
import { orderErrors } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";

const DeleteOrderSchema = z.object({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
});

function storagePathFromStoredValue(filePath: string): string | null {
  if (!/^https?:\/\//i.test(filePath)) return filePath;
  const marker = "/photos/";
  const markerIndex = filePath.indexOf(marker);
  return markerIndex >= 0
    ? decodeURIComponent(filePath.slice(markerIndex + marker.length).split("?")[0])
    : null;
}

export async function deleteOrderCommand(input: unknown) {
  const data = DeleteOrderSchema.parse(input);
  const actor = await requireActor();

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: data.orderId },
      include: { photos: { select: { filePath: true } } },
    });
    if (!order) {
      throw orderErrors.notFound();
    }

    const authResult = authorizeOrderCommand(actor, PERMISSIONS.ORDER.DELETE, {
      createdById: order.createdById,
      deliveryPersonId: order.deliveryPersonId,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
    });
    if (!authResult.allowed) {
      throw orderErrors.forbidden();
    }

    const [allocationCount, evidenceCount, reviewCount, decisionCount, providerRequests] = await Promise.all([
      tx.paymentAllocation.count({ where: { paymentIntent: { orderId: order.id } } }),
      tx.paymentEvidenceSubmission.count({ where: { paymentIntent: { orderId: order.id } } }),
      tx.paymentReviewCase.count({
        where: { OR: [{ orderId: order.id }, { paymentIntent: { orderId: order.id } }] },
      }),
      tx.paymentAuditEvent.count({
        where: {
          orderId: order.id,
          eventType: {
            in: [
              "PAYMENT_AUTO_CONFIRMED",
              "PAYMENT_MANUALLY_APPROVED",
              "PAYMENT_REJECTED",
              "PAYMENT_RECONCILED",
              "PAYMENT_DISPUTED",
              "PAYMENT_EVIDENCE_SUBMITTED",
            ],
          },
        },
      }),
      tx.paymentProviderRequest.findMany({
        where: { paymentIntent: { orderId: order.id } },
        select: { id: true, status: true },
      }),
    ]);
    if (allocationCount + evidenceCount + reviewCount + decisionCount > 0) {
      throw orderErrors.financialActivityPreventsDelete();
    }
    if (providerRequests.some((request) => request.status !== "CANCELLED")) {
      throw orderErrors.providerCancellationPreventsDelete();
    }

    // Draft payment artifacts may be removed before the Order. Immutable lifecycle
    // audit rows remain with nullable references and their metadata snapshots.
    await tx.paymentEvidenceUploadTicket.deleteMany({ where: { paymentIntent: { orderId: order.id } } });
    await tx.paymentProviderRequest.deleteMany({ where: { paymentIntent: { orderId: order.id } } });
    await tx.paymentIntent.deleteMany({ where: { orderId: order.id } });

    // Persist snapshot/outbox while order data is still available. Nothing is
    // delivered externally until this transaction has deleted the order and committed.
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: data.orderId,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        note: `Đơn hàng ${order.orderCode} đã bị xóa bởi ${actor.name}`,
        changedById: actor.id,
        typeNotification: TypeNotification.DELETE_ORDER,
      },
      select: { id: true },
    });

    const event = buildOrderDeletedEvent({
      orderId: order.id,
      orderCode: order.orderCode,
      orderCreatorId: order.createdById,
      currentDeliveryPersonId: order.deliveryPersonId,
      actor: { id: actor.id, name: actor.name },
      logId: log.id,
      toStatus: order.orderStatus,
      toPayment: order.paymentStatus,
    });
    const notificationBatch = await prepareOrderNotifications(tx, [event]);

    // Notification snapshots are self-contained after an order is deleted. Detach
    // their log relation explicitly so deleting the Order does not make Postgres
    // update the same notification_events row through both the Order and
    // OrderStatusLog cascading paths in one statement.
    await tx.notificationEvent.updateMany({
      where: { orderId: order.id },
      data: { logId: null },
    });

    // deleteMany preserves optimistic concurrency while still physically deleting.
    // OrderStatusLog, DeliveryPhoto and TrackingToken are deleted by FK cascade;
    // NotificationEvent/UserNotification survive through SetNull + snapshot.
    const deleteResult = await tx.order.deleteMany({
      where: { id: data.orderId, version: data.version },
    });
    if (deleteResult.count === 0) {
      throw orderErrors.versionConflict();
    }

    return {
      orderId: order.id,
      orderCode: order.orderCode,
      createdById: order.createdById,
      typeNotification: TypeNotification.DELETE_ORDER,
      recipients: notificationBatch.recipients,
      pushDeliveryIds: notificationBatch.pushDeliveryIds,
      storagePaths: order.photos
        .map(({ filePath }) => storagePathFromStoredValue(filePath))
        .filter((path): path is string => Boolean(path)),
    };
  });

  // Database deletion is already committed here. Remove storage objects before
  // publishing the deletion notification; failures are logged without resurrecting DB data.
  if (result.storagePaths.length > 0) {
    const { error } = await supabaseAdmin.storage.from("photos").remove(result.storagePaths);
    if (error) {
      logger.error("Storage cleanup failed after order deletion", {
        orderId: result.orderId,
        storagePaths: result.storagePaths,
        error: error.message,
      });
    }
  }

  publishCommittedOrderMutation(actor, {
    ...result,
    logId: undefined,
    version: data.version + 1,
  });

  logger.info("Order hard deleted", {
    orderId: data.orderId,
    command: "deleteOrder",
  });

  revalidatePath("/orders");
  revalidatePath(`/orders/${data.orderId}`);
  return { success: true, orderCode: result.orderCode };
}
