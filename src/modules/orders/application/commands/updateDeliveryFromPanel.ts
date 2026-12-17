import "server-only";

import { OrderStatus, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { PERMISSIONS } from "@/permissions/registry";
import { orderErrors, orderResult } from "../../domain/types";
import { hasOwn, lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { runOrderOperation } from "../runOrderOperation";

const nullableTrimmedText = (maxLength: number) => z.string()
  .trim()
  .max(maxLength)
  .transform((value) => value || null)
  .nullable()
  .optional();

const DeliveryPatchSchema = z.object({
  deliveryAddress: nullableTrimmedText(500),
  vehicleInfo: nullableTrimmedText(255),
  dispatchNote: nullableTrimmedText(1000),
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


//update thông tin giao hàng
export async function updateDeliveryFromPanelCommand(input: unknown) {
  return runOrderOperation("order.updateDeliveryFromPanel", async () => {
    const parsed = UpdateDeliveryFromPanelSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
    const data = parsed.data;
    const actor = await requireActor();

    const committedResult = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) return orderResult.failure(orderErrors.notFound());

    const requestedActions = [
      data.deliveryAddress !== undefined ? BUSINESS_ACTIONS.ORDER.DELIVERY_ADDRESS_UPDATE : null,
      data.dispatchNote !== undefined ? BUSINESS_ACTIONS.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE : null,
      data.vehicleInfo !== undefined ? BUSINESS_ACTIONS.ORDER.DELIVERY_VEHICLE_UPDATE : null,
    ].filter((action): action is NonNullable<typeof action> => action !== null);
    if (requestedActions.some((action) => !authorizeBusinessAction(actor, action, order).allowed)) {
      return orderResult.failure(orderErrors.forbidden());
    }

    if (data.deliveryPersonId !== undefined) {
      const deliveryAction = data.deliveryPersonId === null
        ? BUSINESS_ACTIONS.ORDER.DELIVERY_UNCLAIM
        : data.deliveryPersonId === actor.id && order.deliveryPersonId === null
          ? BUSINESS_ACTIONS.ORDER.DELIVERY_CLAIM
          : BUSINESS_ACTIONS.ORDER.DELIVERY_ASSIGN;
      const authorization = authorizeBusinessAction(actor, deliveryAction, { ...order, targetDeliveryPersonId: data.deliveryPersonId });
      if (!authorization.allowed) return orderResult.failure(orderErrors.forbidden());

      // không cho phép đổi người giao hàng khi đơn đang giao
      if (data.deliveryPersonId !== order.deliveryPersonId && order.orderStatus === OrderStatus.DELIVERING) {
        return orderResult.failure(orderErrors.driverChangeLocked());
      }

      // kiểm tra người giao hàng có tồn tại và có quyền giao hàng không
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
        if (!driver) return orderResult.failure(orderErrors.driverUnavailable());
      }
    }

    // kiểm tra thay đổi thông tin
    const infoChanged =
      (data.deliveryAddress !== undefined && data.deliveryAddress !== order.deliveryAddress) ||
      (data.vehicleInfo !== undefined && data.vehicleInfo !== order.vehicleInfo) ||
      (data.dispatchNote !== undefined && data.dispatchNote !== order.dispatchNote);
    const driverChanged =
      data.deliveryPersonId !== undefined && data.deliveryPersonId !== order.deliveryPersonId;
    if (!infoChanged && !driverChanged) {
      return orderResult.success({ version: order.version, mutation: null, unchanged: true as const });
    }

    // kiểm tra xung đột dữ liệu
    const semanticSnapshotMatches =
      (data.deliveryAddress === undefined ||
        (hasOwn(data.expected, "deliveryAddress") && data.expected?.deliveryAddress === order.deliveryAddress)) &&
      (data.vehicleInfo === undefined ||
        (hasOwn(data.expected, "vehicleInfo") && data.expected?.vehicleInfo === order.vehicleInfo)) &&
      (data.dispatchNote === undefined ||
        (hasOwn(data.expected, "dispatchNote") && data.expected?.dispatchNote === order.dispatchNote)) &&
      (data.deliveryPersonId === undefined ||
        (hasOwn(data.expected, "deliveryPersonId") && data.expected?.deliveryPersonId === order.deliveryPersonId));
    // resolve phiên bản để tránh conflict
    const versionResult = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches,
    });
    if (!versionResult.success) return versionResult;
    const effectiveVersion = versionResult.data;

    // update thông tin đơn hàng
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
    if (update.count === 0) return orderResult.failure(orderErrors.versionConflict());

    const nextDeliveryPersonId = data.deliveryPersonId === undefined
      ? order.deliveryPersonId
      : data.deliveryPersonId;

    // tạo log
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

    // tạo event để gửi cho frontend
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

    // chuẩn bị và tạo batch notification để gửi thông báo popup
    const notificationBatch = await prepareOrderNotifications(tx, eventDrafts);
    return orderResult.success({
      version: order.version + 1,
      unchanged: false as const,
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
    });
  });

    if (!committedResult.success) return committedResult;
    const committed = committedResult.data;

    if (committed.mutation) {
      publishCommittedOrderMutation(actor, committed.mutation);
      revalidatePath("/orders");
      revalidatePath(`/orders/${data.orderId}`);
      revalidatePath(`/orders/${data.orderId}/edit`);
      revalidatePath(`/orders/${data.orderId}/actions`);
    }
    return orderResult.success(
      { unchanged: committed.unchanged, version: committed.version },
      committed.unchanged ? "Thông tin giao hàng không thay đổi." : "Cập nhật thông tin giao hàng thành công.",
    );
  });
}
