import "server-only";
import { z } from "zod";
import { TypeNotification } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { orderErrors } from "../../domain/types";
import { logger } from "@/infrastructure/logger";
import { buildOrderDeletedEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { PERMISSIONS } from "@/permissions/registry";

const SoftDeleteSchema = z.object({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
});

export async function softDeleteOrderCommand(input: unknown) {
  const data = SoftDeleteSchema.parse(input);
  const actor = await requireActor();

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: data.orderId },
    });
    if (!order || order.deletedAt) {
      throw orderErrors.notFound();
    }

    // Authorize
    const authResult = authorizeOrderCommand(actor, PERMISSIONS.ORDER.DELETE, {
      createdById: order.createdById,
      deliveryPersonId: order.deliveryPersonId,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
    });
    if (!authResult.allowed) {
      throw orderErrors.forbidden();
    }

    // Conditional update by version (soft delete)
    const updateResult = await tx.order.updateMany({
      where: { id: data.orderId, version: data.version },
      data: {
        deletedAt: new Date(),
        deletedById: actor.id,
        version: { increment: 1 },
      },
    });

    if (updateResult.count === 0) {
      throw orderErrors.versionConflict();
    }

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

    return {
      orderId: order.id,
      orderCode: order.orderCode,
      createdById: order.createdById,
      logId: log.id,
      typeNotification: TypeNotification.DELETE_ORDER,
      recipients: notificationBatch.recipients,
      pushDeliveryIds: notificationBatch.pushDeliveryIds,
      version: order.version + 1,
    };
  });

  publishCommittedOrderMutation(actor, result);

  logger.info('Order soft deleted', {
    orderId: data.orderId,
    command: 'softDeleteOrder',
  });

  revalidatePath("/orders");
  revalidatePath(`/orders/${data.orderId}`);
  return { success: true, orderCode: result.orderCode, version: result.version };
}
