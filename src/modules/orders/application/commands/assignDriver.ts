import "server-only";

import { OrderStatus, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { PERMISSIONS } from "@/permissions/registry";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors, orderResult } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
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
    const deliveryAction = data.driverIdOrNull === null
      ? order.deliveryPersonId === actor.id
        ? BUSINESS_ACTIONS.ORDER.DELIVERY_UNCLAIM
        : BUSINESS_ACTIONS.ORDER.DELIVERY_ASSIGN
      : data.driverIdOrNull === actor.id && order.deliveryPersonId === null
        ? BUSINESS_ACTIONS.ORDER.DELIVERY_CLAIM
        : BUSINESS_ACTIONS.ORDER.DELIVERY_ASSIGN;
    const authorization = authorizeBusinessAction(actor, deliveryAction, { ...order, targetDeliveryPersonId: data.driverIdOrNull });
    if (!authorization.allowed) return orderResult.failure(orderErrors.forbidden());

    if (data.expectedDeliveryPersonId !== undefined && order.deliveryPersonId !== data.expectedDeliveryPersonId) {
      return orderResult.failure(orderErrors.versionConflict());
    }
    if (order.deliveryPersonId === data.driverIdOrNull) {
      return orderResult.success({ version: order.version, mutation: null, unchanged: true as const });
    }
    if (order.orderStatus === OrderStatus.DELIVERING) {
      return orderResult.failure(orderErrors.driverChangeLocked());
    }
    if (deliveryAction !== BUSINESS_ACTIONS.ORDER.DELIVERY_ASSIGN &&
      (order.orderStatus === OrderStatus.DELIVERED || order.orderStatus === OrderStatus.CANCELLED)) {
      return orderResult.failure(orderErrors.invalidStatusTransition("Không thể nhận hoặc bỏ nhận đơn đã kết thúc"));
    }
    if (data.driverIdOrNull !== null) {
      const driver = await tx.user.findFirst({
        where: {
          id: data.driverIdOrNull,
          isActive: true,
          role: {
            rolePermissions: {
              some: { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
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
