import "server-only";

import { OrderStatus, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { hasPermission, requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { PERMISSIONS } from "@/permissions/registry";
import { lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";

const AssignDriverSchema = z.object({
  orderId: z.number().int().positive(),
  driverIdOrNull: z.number().int().positive().nullable(),
  version: z.number().int().nonnegative(),
  expectedDeliveryPersonId: z.number().int().positive().nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});

export async function assignDriverCommand(input: unknown) {
  const data = AssignDriverSchema.parse(input);
  const actor = await requireActor();

  const committed = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) throw orderErrors.notFound();
    const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY, order);
    if (!authorization.allowed) throw orderErrors.forbidden();

    const canAssignAny = hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE);
    if (!canAssignAny) {
      if (data.driverIdOrNull !== null && data.driverIdOrNull !== actor.id) {
        throw orderErrors.forbidden();
      }
      if (data.driverIdOrNull === null && order.deliveryPersonId !== actor.id) {
        throw orderErrors.forbidden();
      }
    }

    if (order.deliveryPersonId === data.driverIdOrNull) {
      return { version: order.version, mutation: null };
    }
    if (order.orderStatus === OrderStatus.DELIVERING) {
      throw orderErrors.driverChangeLocked();
    }

    if (data.driverIdOrNull !== null) {
      const driver = await tx.user.findFirst({
        where: {
          id: data.driverIdOrNull,
          isActive: true,
          role: {
            rolePermissions: {
              some: { permission: { code: "order:update:delivery" } },
            },
          },
        },
        select: { id: true },
      });
      if (!driver) throw orderErrors.driverUnavailable();
    }

    const effectiveVersion = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches:
        data.expectedDeliveryPersonId !== undefined &&
        order.deliveryPersonId === data.expectedDeliveryPersonId,
    });

    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: { deliveryPersonId: data.driverIdOrNull, version: { increment: 1 } },
    });
    if (update.count === 0) {
      throw orderErrors.versionConflict();
    }

    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        fromPayment: order.paymentStatus,
        toPayment: order.paymentStatus,
        note: data.note ?? "Cập nhật người giao hàng",
        changedById: actor.id,
        oldDeliveryPersonId: order.deliveryPersonId,
        newDeliveryPersonId: data.driverIdOrNull,
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON,
      },
      select: { id: true },
    });
    const eventDrafts = deriveOrderNotificationEvents({
      order,
      input: {
        orderId: order.id,
        toStatus: order.orderStatus,
        deliveryPersonId: data.driverIdOrNull,
        note: data.note,
      },
      changes: {
        statusChanged: false,
        paymentChanged: false,
        deliveryInfoChanged: false,
        deliveryPersonChanged: true,
      },
      actor: { id: actor.id, name: actor.name },
      logId: log.id,
    });
    const notificationBatch = await prepareOrderNotifications(tx, eventDrafts);
    return {
      version: order.version + 1,
      mutation: {
        orderId: order.id,
        orderCode: order.orderCode,
        createdById: order.createdById,
        logId: log.id,
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: order.version + 1,
      },
    };
  });

  if (!committed.mutation) {
    return { success: true as const, unchanged: true as const, version: committed.version };
  }
  publishCommittedOrderMutation(actor, committed.mutation);
  revalidatePath("/orders");
  revalidatePath(`/orders/${data.orderId}`);
  return { success: true as const, version: committed.version };
}
