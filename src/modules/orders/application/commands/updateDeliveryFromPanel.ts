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


//update thông tin giao hàng
export async function updateDeliveryFromPanelCommand(input: unknown) {
  const data = UpdateDeliveryFromPanelSchema.parse(input);
  const actor = await requireActor();

  const committed = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) throw orderErrors.notFound();

    // kiểm tra quyền update thông tin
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

      // nếu không có quyền giao hàng thì không cho phép đổi người giao hàng thành chính mình hoặc hủy giao hàng
      if (!canAssignAny) {
        if (data.deliveryPersonId !== null && data.deliveryPersonId !== actor.id) {
          throw orderErrors.forbidden();
        }
        if (data.deliveryPersonId === null && order.deliveryPersonId !== actor.id) {
          throw orderErrors.forbidden("Bạn không có quyền giao hàng");
        }
      }

      // không cho phép đổi người giao hàng khi đơn đang giao
      if (data.deliveryPersonId !== order.deliveryPersonId && order.orderStatus === OrderStatus.DELIVERING) {
        throw orderErrors.driverChangeLocked();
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
        if (!driver) throw orderErrors.driverUnavailable();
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
      return { version: order.version, mutation: null };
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
    const effectiveVersion = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches,
    });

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
    if (update.count === 0) throw orderErrors.versionConflict();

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

  // nếu không có mutation thì trả về unchanged
  if (!committed.mutation) {
    return { success: true as const, unchanged: true as const, version: committed.version };
  }

  // publish mutation và invalid cache
  publishCommittedOrderMutation(actor, committed.mutation);
  revalidatePath("/orders");
  revalidatePath(`/orders/${data.orderId}`);
  return { success: true as const, version: committed.version };
}
