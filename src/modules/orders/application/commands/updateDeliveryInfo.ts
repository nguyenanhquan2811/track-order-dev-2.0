import "server-only";

import { TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors, orderResult } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { hasOwn, lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import { runOrderOperation } from "../runOrderOperation";

const nullableTrimmedText = (maxLength: number) => z.string()
  .trim()
  .max(maxLength)
  .transform((value) => value || null)
  .nullable()
  .optional();

const ExpectedDeliveryInfoSchema = z.object({
  deliveryAddress: nullableTrimmedText(500),
  vehicleInfo: nullableTrimmedText(255),
  dispatchNote: nullableTrimmedText(1000),
});

const UpdateDeliveryInfoSchema = z.object({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  deliveryAddress: nullableTrimmedText(500),
  vehicleInfo: nullableTrimmedText(255),
  dispatchNote: nullableTrimmedText(1000),
  expected: ExpectedDeliveryInfoSchema.optional(),
  note: z.string().trim().max(1000).nullable().optional(),
}).refine((value) =>
  value.deliveryAddress !== undefined ||
  value.vehicleInfo !== undefined ||
  value.dispatchNote !== undefined,
{ message: "Không có thông tin giao hàng cần cập nhật" });

export async function updateDeliveryInfoCommand(input: unknown) {
  return runOrderOperation("order.updateDeliveryInfo", async () => {
    const parsed = UpdateDeliveryInfoSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
    const data = parsed.data;
    const actor = await requireActor();

    const committedResult = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) return orderResult.failure(orderErrors.notFound());
    const requestedActions = [
      data.deliveryAddress !== undefined ? BUSINESS_ACTIONS.ORDER.DELIVERY_ADDRESS_UPDATE : null,
      data.vehicleInfo !== undefined ? BUSINESS_ACTIONS.ORDER.DELIVERY_VEHICLE_UPDATE : null,
      data.dispatchNote !== undefined ? BUSINESS_ACTIONS.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE : null,
    ].filter((action): action is NonNullable<typeof action> => action !== null);
    if (requestedActions.some((action) => !authorizeBusinessAction(actor, action, order).allowed)) return orderResult.failure(orderErrors.forbidden());

    const changed =
      (data.deliveryAddress !== undefined && data.deliveryAddress !== order.deliveryAddress) ||
      (data.vehicleInfo !== undefined && data.vehicleInfo !== order.vehicleInfo) ||
      (data.dispatchNote !== undefined && data.dispatchNote !== order.dispatchNote);
    if (!changed) {
      return orderResult.success({ version: order.version, mutation: null, unchanged: true as const });
    }

    const semanticSnapshotMatches =
      (data.deliveryAddress === undefined ||
        (hasOwn(data.expected, "deliveryAddress") && data.expected?.deliveryAddress === order.deliveryAddress)) &&
      (data.vehicleInfo === undefined ||
        (hasOwn(data.expected, "vehicleInfo") && data.expected?.vehicleInfo === order.vehicleInfo)) &&
      (data.dispatchNote === undefined ||
        (hasOwn(data.expected, "dispatchNote") && data.expected?.dispatchNote === order.dispatchNote));
    const versionResult = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches,
    });
    if (!versionResult.success) return versionResult;
    const effectiveVersion = versionResult.data;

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
      return orderResult.failure(orderErrors.versionConflict());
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
    return orderResult.success({
      version: order.version + 1,
      unchanged: false as const,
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
      committed.unchanged ? "Thông tin giao hàng không thay đổi." : "Cập nhật thông tin giao hàng thành công.",
    );
  });
}
