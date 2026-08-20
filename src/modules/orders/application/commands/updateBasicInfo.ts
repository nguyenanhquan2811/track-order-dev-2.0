import "server-only";

import { OrderDelivery, OrderType, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeOrderCommand } from "@/modules/authz/policies/orderCommands";
import { buildOrderBasicInfoUpdatedEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import { orderErrors } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { PERMISSIONS } from "@/permissions/registry";

const UpdateBasicInfoSchema = z.object({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  customerName: z.string().trim().min(2).max(255),
  orderType: z.nativeEnum(OrderType),
  orderDelivery: z.nativeEnum(OrderDelivery),
  salesNote: z.string().trim().max(1000).nullable().optional(),
});

// 
export async function updateBasicInfoCommand(input: unknown) {
  const data = UpdateBasicInfoSchema.parse(input);
  const actor = await requireActor();

  const current = await prisma.order.findFirst({ where: { id: data.orderId, deletedAt: null } });
  if (!current) throw orderErrors.notFound();
  // Thêm điều kiện để kiểm tra xem order có đang ở trạng thái có thể cập nhật hay không
  const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_BASIC, current);
  if (!authorization.allowed) throw orderErrors.forbidden();

  const slaDeadline = data.orderType !== current.orderType
    ? await calculateSlaDeadline(current.createdAt, data.orderType)
    : current.slaDeadline;

  const committed = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: data.orderId, deletedAt: null } });
    if (!order) throw orderErrors.notFound();
    const freshAuthorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_BASIC, order);
    if (!freshAuthorization.allowed) throw orderErrors.forbidden();

    const update = await tx.order.updateMany({
      where: { id: order.id, version: data.version, deletedAt: null },
      data: {
        customerName: data.customerName,
        orderType: data.orderType,
        orderDelivery: data.orderDelivery,
        salesNote: data.salesNote || null,
        slaDeadline,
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
        note: "Cập nhật thông tin cơ bản đơn hàng",
        changedById: actor.id,
        typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO,
      },
      select: { id: true },
    });
    const event = buildOrderBasicInfoUpdatedEvent({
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
      typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO,
      recipients: notificationBatch.recipients,
      pushDeliveryIds: notificationBatch.pushDeliveryIds,
      version: order.version + 1,
    };
  });

  publishCommittedOrderMutation(actor, committed);
  revalidatePath("/orders");
  revalidatePath(`/orders/${data.orderId}`);
  return { success: true as const, version: committed.version };
}
