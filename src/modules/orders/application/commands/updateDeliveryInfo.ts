import "server-only";

import { TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { PERMISSIONS } from "@/permissions/registry";
import { hasOwn, lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";

const ExpectedDeliveryInfoSchema = z.object({
  deliveryAddress: z.string().nullable().optional(),
  vehicleInfo: z.string().nullable().optional(),
  dispatchNote: z.string().nullable().optional(),
});

const UpdateDeliveryInfoSchema = z.object({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  deliveryAddress: z.string().trim().max(500).nullable().optional(),
  vehicleInfo: z.string().trim().max(255).nullable().optional(),
  dispatchNote: z.string().trim().max(1000).nullable().optional(),
  expected: ExpectedDeliveryInfoSchema.optional(),
  note: z.string().trim().max(1000).nullable().optional(),
}).refine((value) =>
  value.deliveryAddress !== undefined ||
  value.vehicleInfo !== undefined ||
  value.dispatchNote !== undefined,
{ message: "Không có thông tin giao hàng cần cập nhật" });

export async function updateDeliveryInfoCommand(input: unknown) {
  const data = UpdateDeliveryInfoSchema.parse(input);
  const actor = await requireActor();

  const committed = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) throw orderErrors.notFound();
    const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_INFOR, order);
    if (!authorization.allowed) throw orderErrors.forbidden();

    const changed =
      (data.deliveryAddress !== undefined && data.deliveryAddress !== order.deliveryAddress) ||
      (data.vehicleInfo !== undefined && data.vehicleInfo !== order.vehicleInfo) ||
      (data.dispatchNote !== undefined && data.dispatchNote !== order.dispatchNote);
    if (!changed) return { version: order.version, mutation: null };

    const semanticSnapshotMatches =
      (data.deliveryAddress === undefined ||
        (hasOwn(data.expected, "deliveryAddress") && data.expected?.deliveryAddress === order.deliveryAddress)) &&
      (data.vehicleInfo === undefined ||
        (hasOwn(data.expected, "vehicleInfo") && data.expected?.vehicleInfo === order.vehicleInfo)) &&
      (data.dispatchNote === undefined ||
        (hasOwn(data.expected, "dispatchNote") && data.expected?.dispatchNote === order.dispatchNote));
    const effectiveVersion = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches,
    });

    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: {
        ...(data.deliveryAddress !== undefined ? { deliveryAddress: data.deliveryAddress || null } : {}),
        ...(data.vehicleInfo !== undefined ? { vehicleInfo: data.vehicleInfo || null } : {}),
        ...(data.dispatchNote !== undefined ? { dispatchNote: data.dispatchNote || null } : {}),
        version: { increment: 1 },
      },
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
        note: data.note ?? "Cập nhật thông tin giao hàng",
        changedById: actor.id,
        oldDeliveryAddress: order.deliveryAddress,
        newDeliveryAddress: data.deliveryAddress !== undefined ? data.deliveryAddress : order.deliveryAddress,
        oldVehicleInfo: order.vehicleInfo,
        newVehicleInfo: data.vehicleInfo !== undefined ? data.vehicleInfo : order.vehicleInfo,
        oldDispatchNote: order.dispatchNote,
        newDispatchNote: data.dispatchNote !== undefined ? data.dispatchNote : order.dispatchNote,
        typeNotification: TypeNotification.UPDATE_DELIVERY_INFO,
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
        note: data.note,
      },
      changes: {
        statusChanged: false,
        paymentChanged: false,
        deliveryInfoChanged: true,
        deliveryPersonChanged: false,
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
        typeNotification: TypeNotification.UPDATE_DELIVERY_INFO,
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
