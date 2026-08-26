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
import { hasOwn, lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";

const BasicInfoFieldsSchema = z.object({
  customerName: z.string().trim().min(2).max(255).optional(),
  orderType: z.nativeEnum(OrderType).optional(),
  orderDelivery: z.nativeEnum(OrderDelivery).optional(),
  salesNote: z.string().trim().max(1000).nullable().optional(),
});

const UpdateBasicInfoSchema = BasicInfoFieldsSchema.extend({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  expected: BasicInfoFieldsSchema.optional(),
}).refine((value) =>
  value.customerName !== undefined ||
  value.orderType !== undefined ||
  value.orderDelivery !== undefined ||
  value.salesNote !== undefined,
{ message: "Không có thông tin cơ bản cần cập nhật" });

// 
export async function updateBasicInfoCommand(input: unknown) {
  const data = UpdateBasicInfoSchema.parse(input);
  const actor = await requireActor();

  const committed = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) throw orderErrors.notFound();
    const freshAuthorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_BASIC, order);
    if (!freshAuthorization.allowed) throw orderErrors.forbidden();

    const changed =
      (data.customerName !== undefined && data.customerName !== order.customerName) ||
      (data.orderType !== undefined && data.orderType !== order.orderType) ||
      (data.orderDelivery !== undefined && data.orderDelivery !== order.orderDelivery) ||
      (data.salesNote !== undefined && data.salesNote !== order.salesNote);
    if (!changed) return { version: order.version, mutation: null };

    const semanticSnapshotMatches =
      (data.customerName === undefined ||
        (hasOwn(data.expected, "customerName") && data.expected?.customerName === order.customerName)) &&
      (data.orderType === undefined ||
        (hasOwn(data.expected, "orderType") && data.expected?.orderType === order.orderType)) &&
      (data.orderDelivery === undefined ||
        (hasOwn(data.expected, "orderDelivery") && data.expected?.orderDelivery === order.orderDelivery)) &&
      (data.salesNote === undefined ||
        (hasOwn(data.expected, "salesNote") && data.expected?.salesNote === order.salesNote));
    const effectiveVersion = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches,
    });
    const slaDeadline = data.orderType !== undefined && data.orderType !== order.orderType
      ? await calculateSlaDeadline(order.createdAt, data.orderType)
      : order.slaDeadline;

    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: {
        ...(data.customerName !== undefined ? { customerName: data.customerName } : {}),
        ...(data.orderType !== undefined ? { orderType: data.orderType } : {}),
        ...(data.orderDelivery !== undefined ? { orderDelivery: data.orderDelivery } : {}),
        ...(data.salesNote !== undefined ? { salesNote: data.salesNote } : {}),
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
      version: order.version + 1,
      mutation: {
        orderId: order.id,
        orderCode: order.orderCode,
        createdById: order.createdById,
        logId: log.id,
        typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO,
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
