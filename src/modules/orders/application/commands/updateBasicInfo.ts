import "server-only";

import { OrderDelivery, OrderStatus, OrderType, PaymentStatus, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { buildOrderBasicInfoUpdatedEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import { orderErrors, orderResult } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { hasOwn, lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import { parseVndAmount, vndAmountStringSchema } from "@/modules/payments/domain/amount";
import { closeActivePaymentIntent, rotatePaymentIntent } from "@/modules/payments/application/intentLifecycle";
import { publishCommittedPublicPaymentSignal, type PublicPaymentSignal } from "@/modules/payments/publicRealtime";
import { ORDER_DELIVERY_LABELS, ORDER_TYPE_DETAIL_LABELS } from "../../transitions";
import { runOrderOperation } from "../runOrderOperation";

const BasicInfoFieldsSchema = z.object({
  customerName: z.string().trim().min(2).max(255).optional(),
  orderType: z.nativeEnum(OrderType).optional(),
  orderDelivery: z.nativeEnum(OrderDelivery).optional(),
  salesNote: z.string().trim().max(1000).nullable().optional(),
  totalAmount: z.union([vndAmountStringSchema, z.null()]).optional(),
});

const UpdateBasicInfoSchema = BasicInfoFieldsSchema.extend({
  orderId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  expected: BasicInfoFieldsSchema.optional(),
}).refine((value) =>
  value.customerName !== undefined ||
  value.orderType !== undefined ||
  value.orderDelivery !== undefined ||
  value.salesNote !== undefined ||
  value.totalAmount !== undefined,
{ message: "Không có thông tin cơ bản cần cập nhật" });

// 
export async function updateBasicInfoCommand(input: unknown) {
  return runOrderOperation("order.updateBasicInfo", async () => {
    const parsed = UpdateBasicInfoSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
    const data = parsed.data;
    const actor = await requireActor();

    const committedResult = await prisma.$transaction(async (tx) => {
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) return orderResult.failure(orderErrors.notFound());
    const freshAuthorization = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.BASIC_INFO_UPDATE, order);
    if (!freshAuthorization.allowed) return orderResult.failure(orderErrors.forbidden());

    const requestedTotalAmount = data.totalAmount === undefined
      ? undefined
      : data.totalAmount === null
        ? null
        : parseVndAmount(data.totalAmount);
    if (order.parentOrderId != null && requestedTotalAmount !== undefined && requestedTotalAmount !== null) {
      return orderResult.failure(
        orderErrors.invalidInput("Đơn bù/đổi (KN) không phát sinh giá trị thanh toán."),
      );
    }
    const amountChanged = requestedTotalAmount !== undefined && requestedTotalAmount !== order.totalAmount;

    const changed =
      (data.customerName !== undefined && data.customerName !== order.customerName) ||
      (data.orderType !== undefined && data.orderType !== order.orderType) ||
      (data.orderDelivery !== undefined && data.orderDelivery !== order.orderDelivery) ||
      (data.salesNote !== undefined && data.salesNote !== order.salesNote) ||
      amountChanged;
    if (!changed) {
      return orderResult.success({ version: order.version, mutation: null, unchanged: true as const });
    }

    const semanticSnapshotMatches =
      (data.customerName === undefined ||
        (hasOwn(data.expected, "customerName") && data.expected?.customerName === order.customerName)) &&
      (data.orderType === undefined ||
        (hasOwn(data.expected, "orderType") && data.expected?.orderType === order.orderType)) &&
      (data.orderDelivery === undefined ||
        (hasOwn(data.expected, "orderDelivery") && data.expected?.orderDelivery === order.orderDelivery)) &&
      (data.salesNote === undefined ||
        (hasOwn(data.expected, "salesNote") && data.expected?.salesNote === order.salesNote)) &&
      (data.totalAmount === undefined ||
        (hasOwn(data.expected, "totalAmount") &&
          data.expected?.totalAmount === (order.totalAmount?.toString() ?? null)));
    const versionResult = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches,
    });
    if (!versionResult.success) return versionResult;
    const effectiveVersion = versionResult.data;
    const deliveryChanged = data.orderDelivery !== undefined && data.orderDelivery !== order.orderDelivery;
    const orderTypeChanged = data.orderType !== undefined && data.orderType !== order.orderType;

    if (
      deliveryChanged &&
      (order.orderStatus === OrderStatus.DELIVERING ||
        order.orderStatus === OrderStatus.DELIVERED ||
        order.orderStatus === OrderStatus.CANCELLED)
    ) {
      return orderResult.failure(orderErrors.deliveryMethodLocked());
    }

    if (
      orderTypeChanged &&
      (order.orderStatus === OrderStatus.DELIVERED || order.orderStatus === OrderStatus.CANCELLED)
    ) {
      return orderResult.failure(orderErrors.orderTypeLocked());
    }

    const slaDeadline = orderTypeChanged
      ? await calculateSlaDeadline(order.createdAt, data.orderType!, tx)
      : order.slaDeadline;

    if (amountChanged) {
      if (
        order.orderStatus === OrderStatus.CANCELLED ||
        order.paymentStatus === PaymentStatus.AWAIT_APPROVAL ||
        order.paymentStatus === PaymentStatus.PAID
      ) {
        return orderResult.failure(orderErrors.paymentAmountLocked());
      }
    }

    // Mutation đầu tiên để conflict có thể trả failure mà không commit side effect thanh toán.
    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: {
        ...(data.customerName !== undefined ? { customerName: data.customerName } : {}),
        ...(data.orderType !== undefined ? { orderType: data.orderType } : {}),
        ...(data.orderDelivery !== undefined ? { orderDelivery: data.orderDelivery } : {}),
        ...(data.salesNote !== undefined ? { salesNote: data.salesNote } : {}),
        ...(requestedTotalAmount !== undefined ? { totalAmount: requestedTotalAmount } : {}),
        slaDeadline,
        version: { increment: 1 },
      },
    });
    if (update.count === 0) return orderResult.failure(orderErrors.versionConflict());

    const publicPaymentSignals: PublicPaymentSignal[] = [];
    if (amountChanged) {
      if (order.paymentStatus !== PaymentStatus.CASH && requestedTotalAmount !== null && requestedTotalAmount !== undefined) {
        const previousIntent = await tx.paymentIntent.findFirst({
          where: { orderId: order.id, status: "ACTIVE" },
          select: { publicId: true },
        });
        const replacementIntent = await rotatePaymentIntent(tx, {
          orderId: order.id,
          orderCode: order.orderCode,
          amount: requestedTotalAmount,
          actor: { id: actor.id, name: actor.name },
        });
        for (const publicPaymentId of new Set([
          previousIntent?.publicId,
          replacementIntent.publicId,
        ].filter((value): value is string => Boolean(value)))) {
          publicPaymentSignals.push({
            publicPaymentId,
            publicStatus: "NOT_CONFIRMED",
            updatedAt: new Date().toISOString(),
            evidenceSubmitted: false,
          });
        }
      } else if (order.paymentStatus !== PaymentStatus.CASH && requestedTotalAmount === null) {
        const closedIntent = await closeActivePaymentIntent(tx, {
          orderId: order.id,
          status: "CANCELLED",
          actor: { id: actor.id, name: actor.name },
          eventType: "INTENT_CANCELLED_AMOUNT_REMOVED",
        });
        if (closedIntent) {
          publicPaymentSignals.push({
            publicPaymentId: closedIntent.publicId,
            publicStatus: "CANCELLED",
            updatedAt: new Date().toISOString(),
            evidenceSubmitted: false,
          });
        }
      }
      await tx.paymentAuditEvent.create({
        data: {
          eventType: "ORDER_AMOUNT_CHANGED",
          orderId: order.id,
          actorType: "USER",
          actorId: actor.id,
          actorDisplay: actor.name,
          decisionSource: "SYSTEM",
          metadata: {
            previousAmount: order.totalAmount?.toString() ?? null,
            nextAmount: requestedTotalAmount?.toString() ?? null,
            currency: "VND",
          },
        },
      });
    }

    // Audit note đồng thời là nguồn description cho notification: ghi rõ trường nào đổi
    // để người vận hành không phải mở từng đơn chỉ để tìm điểm khác biệt.
    const compactAuditValue = (value: string, maxCodePoints = 30) => {
      const codePoints = Array.from(value.trim());
      return codePoints.length <= maxCodePoints
        ? codePoints.join("")
        : `${codePoints.slice(0, maxCodePoints - 1).join("")}…`;
    };
    const changedDetails: string[] = [];
    if (data.customerName !== undefined && data.customerName !== order.customerName) {
      changedDetails.push(
        `khách “${compactAuditValue(order.customerName)}” → “${compactAuditValue(data.customerName)}”`,
      );
    }
    if (data.orderType !== undefined && data.orderType !== order.orderType) {
      changedDetails.push(
        `loại đơn ${ORDER_TYPE_DETAIL_LABELS[order.orderType]} → ${ORDER_TYPE_DETAIL_LABELS[data.orderType]}`,
      );
    }
    if (data.orderDelivery !== undefined && data.orderDelivery !== order.orderDelivery) {
      changedDetails.push(
        `hình thức ${ORDER_DELIVERY_LABELS[order.orderDelivery]} → ${ORDER_DELIVERY_LABELS[data.orderDelivery]}`,
      );
    }
    if (amountChanged) {
      const previousAmount = order.totalAmount === null
        ? "chưa đặt"
        : `${order.totalAmount.toLocaleString("vi-VN")}đ`;
      const nextAmount = requestedTotalAmount === null
        ? "đã xóa"
        : `${requestedTotalAmount?.toLocaleString("vi-VN")}đ`;
      changedDetails.push(`giá trị đơn ${previousAmount} → ${nextAmount}`);
    }
    if (data.salesNote !== undefined && data.salesNote !== order.salesNote) {
      const noteSummary = data.salesNote?.trim()
        ? `“${compactAuditValue(data.salesNote, 45)}”`
        : "đã xóa";
      changedDetails.push(`ghi chú bán hàng → ${noteSummary}`);
    }

    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: order.orderStatus,
        fromPayment: order.paymentStatus,
        toPayment: order.paymentStatus,
        note: changedDetails.length
          ? `Thay đổi ${changedDetails.join("; ")}`
          : "Cập nhật thông tin cơ bản đơn hàng",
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
    return orderResult.success({
      version: order.version + 1,
      unchanged: false as const,
      mutation: {
        orderId: order.id,
        orderCode: order.orderCode,
        createdById: order.createdById,
        logId: log.id,
        typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: order.version + 1,
        publicPaymentSignals,
      },
    });
  });

    if (!committedResult.success) return committedResult;
    const committed = committedResult.data;
    if (committed.mutation) {
      publishCommittedOrderMutation(actor, committed.mutation);
      committed.mutation.publicPaymentSignals.forEach((signal) => publishCommittedPublicPaymentSignal(signal));
      revalidatePath("/");
      revalidatePath("/tasks");
      revalidatePath("/orders");
      revalidatePath(`/orders/${data.orderId}`);
      revalidatePath(`/orders/${data.orderId}/edit`);
    }
    return orderResult.success(
      { unchanged: committed.unchanged, version: committed.version },
      committed.unchanged ? "Thông tin đơn hàng không thay đổi." : "Cập nhật thông tin đơn hàng thành công.",
    );
  });
}
