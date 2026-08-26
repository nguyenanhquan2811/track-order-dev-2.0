import "server-only";

import { OrderStatus, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { hasPermission, requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { PERMISSIONS } from "@/permissions/registry";
import { orderErrors } from "../../domain/types";
import { hasOwn, lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import { publishCommittedOrderMutation } from "./mutationSupport";

const DeliveryPatchSchema = z.object({
  deliveryAddress: z.string().trim().max(500).nullable().optional(),
  vehicleInfo: z.string().trim().max(255).nullable().optional(),
  dispatchNote: z.string().trim().max(1000).nullable().optional(),
  deliveryPersonId: z.number().int().positive().nullable().optional(),
});

const UpdateDeliveryFromPanelSchema = DeliveryPatchSchema.extend({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  expected: DeliveryPatchSchema.optional(),
  note: z.string().trim().max(1000).nullable().optional(),
}).refine((value) =>
  value.deliveryAddress !== undefined ||
  value.vehicleInfo !== undefined ||
  value.dispatchNote !== undefined ||
  value.deliveryPersonId !== undefined,
{ message: "Không có thông tin giao hàng cần cập nhật" });

export async function updateDeliveryFromPanelCommand(input: unknown) {
  const data = UpdateDeliveryFromPanelSchema.parse(input);
  const actor = await requireActor();

  const committed = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) throw orderErrors.notFound();

    const hasInfoInput =
      data.deliveryAddress !== undefined ||
      data.vehicleInfo !== undefined ||
      data.dispatchNote !== undefined;
    if (hasInfoInput) {
      const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_INFOR, order);
      if (!authorization.allowed) throw orderErrors.forbidden(authorization.reason);
    }

    if (data.deliveryPersonId !== undefined) {
      const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY, order);
      if (!authorization.allowed) throw orderErrors.forbidden(authorization.reason);

      const canAssignAny = hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE);
      if (!canAssignAny) {
        if (data.deliveryPersonId !== null && data.deliveryPersonId !== actor.id) {
          throw orderErrors.forbidden();
        }
        if (data.deliveryPersonId === null && order.deliveryPersonId !== actor.id) {
          throw orderErrors.forbidden();
        }
      }
      if (data.deliveryPersonId !== order.deliveryPersonId && order.orderStatus === OrderStatus.DELIVERING) {
        throw orderErrors.driverChangeLocked();
      }
      if (data.deliveryPersonId !== null && data.deliveryPersonId !== order.deliveryPersonId) {
        const driver = await tx.user.findFirst({
          where: {
            id: data.deliveryPersonId,
            isActive: true,
            role: {
              rolePermissions: {
                some: { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
              },
            },
          },
          select: { id: true },
        });
        if (!driver) throw orderErrors.driverUnavailable();
      }
    }

    const infoChanged =
      (data.deliveryAddress !== undefined && data.deliveryAddress !== order.deliveryAddress) ||
      (data.vehicleInfo !== undefined && data.vehicleInfo !== order.vehicleInfo) ||
      (data.dispatchNote !== undefined && data.dispatchNote !== order.dispatchNote);
    const driverChanged =
      data.deliveryPersonId !== undefined && data.deliveryPersonId !== order.deliveryPersonId;
    if (!infoChanged && !driverChanged) {
      return { version: order.version, mutation: null };
    }

    const semanticSnapshotMatches =
      (data.deliveryAddress === undefined ||
        (hasOwn(data.expected, "deliveryAddress") && data.expected?.deliveryAddress === order.deliveryAddress)) &&
      (data.vehicleInfo === undefined ||
        (hasOwn(data.expected, "vehicleInfo") && data.expected?.vehicleInfo === order.vehicleInfo)) &&
      (data.dispatchNote === undefined ||
        (hasOwn(data.expected, "dispatchNote") && data.expected?.dispatchNote === order.dispatchNote)) &&
      (data.deliveryPersonId === undefined ||
        (hasOwn(data.expected, "deliveryPersonId") && data.expected?.deliveryPersonId === order.deliveryPersonId));
    const effectiveVersion = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches,
    });

    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: {
        ...(data.deliveryAddress !== undefined ? { deliveryAddress: data.deliveryAddress } : {}),
        ...(data.vehicleInfo !== undefined ? { vehicleInfo: data.vehicleInfo } : {}),
        ...(data.dispatchNote !== undefined ? { dispatchNote: data.dispatchNote } : {}),
        ...(data.deliveryPersonId !== undefined ? { deliveryPersonId: data.deliveryPersonId } : {}),
        version: { increment: 1 },
      },
    });
    if (update.count === 0) throw orderErrors.versionConflict();

    const nextDeliveryPersonId = data.deliveryPersonId === undefined
      ? order.deliveryPersonId
      : data.deliveryPersonId;
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        fromPayment: order.paymentStatus,
        toPayment: order.paymentStatus,
        note: data.note ?? (infoChanged ? "Cập nhật thông tin giao hàng" : "Cập nhật người giao hàng"),
        changedById: actor.id,
        oldDeliveryPersonId: order.deliveryPersonId,
        newDeliveryPersonId: nextDeliveryPersonId,
        oldDeliveryAddress: order.deliveryAddress,
        newDeliveryAddress: data.deliveryAddress !== undefined ? data.deliveryAddress : order.deliveryAddress,
        oldVehicleInfo: order.vehicleInfo,
        newVehicleInfo: data.vehicleInfo !== undefined ? data.vehicleInfo : order.vehicleInfo,
        oldDispatchNote: order.dispatchNote,
        newDispatchNote: data.dispatchNote !== undefined ? data.dispatchNote : order.dispatchNote,
        typeNotification: infoChanged
          ? TypeNotification.UPDATE_DELIVERY_INFO
          : TypeNotification.UPDATE_DELIVERY_PERSON,
      },
      select: { id: true },
    });
    const eventDrafts = deriveOrderNotificationEvents({
      order,
      input: {
        orderId: order.id,
        toStatus: order.orderStatus,
        deliveryAddress: data.deliveryAddress,
        vehicleInfo: data.vehicleInfo,
        dispatchNote: data.dispatchNote,
        deliveryPersonId: data.deliveryPersonId,
        note: data.note,
      },
      changes: {
        statusChanged: false,
        paymentChanged: false,
        deliveryInfoChanged: infoChanged,
        deliveryPersonChanged: driverChanged,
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
        typeNotification: infoChanged
          ? TypeNotification.UPDATE_DELIVERY_INFO
          : TypeNotification.UPDATE_DELIVERY_PERSON,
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
