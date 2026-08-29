import "server-only";

import { OrderStatus, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { hasPermission, requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors, orderResult } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { PERMISSIONS } from "@/permissions/registry";
import { lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import { runOrderOperation } from "../runOrderOperation";

const AssignDriverSchema = z.object({
  orderId: z.number().int().positive(),
  driverIdOrNull: z.number().int().positive().nullable(),
  version: z.number().int().nonnegative(),
  expectedDeliveryPersonId: z.number().int().positive().nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});

export async function assignDriverCommand(input: unknown) {
  return runOrderOperation("order.assignDriver", async () => {
    const parsed = AssignDriverSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
    const data = parsed.data;
    const actor = await requireActor();

    const committedResult = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) return orderResult.failure(orderErrors.notFound());
    const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY, order);
    if (!authorization.allowed) return orderResult.failure(orderErrors.forbidden());

    const canAssignAny = hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE) || hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR);
    if (!canAssignAny) {
      if (data.driverIdOrNull !== null && data.driverIdOrNull !== actor.id) {
        return orderResult.failure(orderErrors.forbidden());
      }
      if (data.driverIdOrNull === null && order.deliveryPersonId !== actor.id) {
        return orderResult.failure(orderErrors.forbidden());
      }
    }

    if (order.deliveryPersonId === data.driverIdOrNull) {
      return orderResult.success({ version: order.version, mutation: null, unchanged: true as const });
    }
    if (order.orderStatus === OrderStatus.DELIVERING) {
      return orderResult.failure(orderErrors.driverChangeLocked());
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
      if (!driver) return orderResult.failure(orderErrors.driverUnavailable());
    }

    const versionResult = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches:
        data.expectedDeliveryPersonId !== undefined &&
        order.deliveryPersonId === data.expectedDeliveryPersonId,
    });
    if (!versionResult.success) return versionResult;
    const effectiveVersion = versionResult.data;

    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: { deliveryPersonId: data.driverIdOrNull, version: { increment: 1 } },
    });
    if (update.count === 0) {
      return orderResult.failure(orderErrors.versionConflict());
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
    return orderResult.success({
      version: order.version + 1,
      unchanged: false as const,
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
    });
  });

    if (!committedResult.success) return committedResult;
    const committed = committedResult.data;
    if (committed.mutation) {
      publishCommittedOrderMutation(actor, committed.mutation);
      revalidatePath("/orders");
      revalidatePath(`/orders/${data.orderId}`);
    }
    return orderResult.success(
      { unchanged: committed.unchanged, version: committed.version },
      committed.unchanged ? "Người giao hàng không thay đổi." : "Cập nhật người giao hàng thành công.",
    );
  }, { inputType: typeof input });
}
