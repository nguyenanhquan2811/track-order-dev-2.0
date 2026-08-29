import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeOrderStatusTransition } from "@/modules/authz/policies/orderCommands";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors } from "../../domain/types";
import { isValidStatusTransition } from "../../domain/orderStateMachine";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { TRACKING_EXPIRY_DAYS } from "@/modules/tracking/constants";
import { lockOrderForMutation, resolveOrderMutationVersion } from "./orderMutationConcurrency";
import {
  closeActivePaymentIntent,
  createPaymentIntent,
  PaymentConfigurationError,
} from "@/modules/payments/application/intentLifecycle";
import { publishCommittedPublicPaymentSignal, type PublicPaymentSignal } from "@/modules/payments/publicRealtime";

const TransitionOrderStatusSchema = z.object({
  orderId: z.number().int().positive(),
  toStatus: z.nativeEnum(OrderStatus),
  version: z.number().int().nonnegative(),
  expectedOrderStatus: z.nativeEnum(OrderStatus).optional(),
  note: z.string().trim().max(1000).optional().nullable(),
});

async function validateEvidence(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  order: Awaited<ReturnType<typeof prisma.order.findUnique>> & {},
  toStatus: OrderStatus,
) {
  if (!order) return;

  // Kiểm tra khi chuyển sang trạng thái PREPARED 
  if (toStatus === OrderStatus.PREPARED) {
    // và orderDelivery === DELIVERY
    if (order.orderDelivery === OrderDelivery.DELIVERY) {
      if (!order.deliveryAddress || !order.vehicleInfo || !order.deliveryPersonId) {
        if (!order.deliveryAddress) {
          throw orderErrors.invalidStatusTransition("Thiếu địa chỉ giao hàng");
        }
        if (!order.vehicleInfo) {
          throw orderErrors.invalidStatusTransition("Thiếu phương tiện giao hàng");
        }
        if (!order.deliveryPersonId) {
          throw orderErrors.invalidStatusTransition("Thiếu người phụ trách giao hàng");
        }

      }
    } else if (!order.deliveryPersonId) {
      throw orderErrors.invalidStatusTransition("Thiếu người phụ trách giao đơn");
    }
  }

  // Kiểm tra khi chuyển sang trạng thái DELIVERING
  if (toStatus === OrderStatus.DELIVERING) {
    const beforePhoto = await tx.deliveryPhoto.findFirst({
      where: { orderId: order.id, photoType: PhotoType.BEFORE_DELIVERY },
      select: { id: true },
    });
    if (!beforePhoto) {
      throw orderErrors.invalidStatusTransition("Thiếu ảnh trước khi giao");
    }
  }

  // Kiểm tra khi chuyển sang trạng thái DELIVERED
  if (toStatus === OrderStatus.DELIVERED) {
    const requiredTypes = order.orderDelivery === OrderDelivery.DELIVERY
      ? [PhotoType.AFTER_DELIVERY, PhotoType.RECEIPT]
      : [PhotoType.AFTER_DELIVERY];
    const photos = await tx.deliveryPhoto.findMany({
      where: { orderId: order.id, photoType: { in: requiredTypes } },
      select: { photoType: true },
    });
    const present = new Set(photos.map((photo) => photo.photoType));
    if (requiredTypes.some((type) => !present.has(type))) {
      throw orderErrors.invalidStatusTransition("Thiếu ảnh giao hàng bắt buộc");
    }
  }
}

// Xử lý chuyển trạng thái đơn hàng
export async function transitionOrderStatusCommand(input: unknown) {
  const data = TransitionOrderStatusSchema.parse(input);
  const actor = await requireActor();

  // Bắt đầu transaction
  const committed = await prisma.$transaction(async (tx) => {
    // Tìm đơn hàng
    const order = await lockOrderForMutation(tx, data.orderId);
    if (!order) throw orderErrors.notFound();

    // Kiểm tra quyền
    const authorization = authorizeOrderStatusTransition(actor, order, data.toStatus);
    if (!authorization.allowed) throw orderErrors.forbidden(authorization.reason);

    const effectiveVersion = resolveOrderMutationVersion({
      currentVersion: order.version,
      requestedVersion: data.version,
      semanticSnapshotMatches:
        data.expectedOrderStatus !== undefined &&
        order.orderStatus === data.expectedOrderStatus,
    });

    // Kiểm tra chuyển trạng thái hợp lệ
    if (!isValidStatusTransition(order.orderStatus, data.toStatus, order.orderDelivery)) {
      throw orderErrors.invalidStatusTransition();
    }

    // Kiểm tra quyền khi chuyển sang trạng thái DELIVERING hoặc DELIVERED
    if (
      (data.toStatus === OrderStatus.DELIVERING || data.toStatus === OrderStatus.DELIVERED) &&
      order.deliveryPersonId !== actor.id
    ) {
      throw orderErrors.forbidden("⚠ Bạn không phải là tài xế được chỉ định để giao đơn này.");
    }

    // Validate bằng chứng
    await validateEvidence(tx, order, data.toStatus);

    // Xử lý thanh toán
    const publicPaymentSignals: PublicPaymentSignal[] = [];
    let nextPaymentStatus = order.paymentStatus;
    if (data.toStatus === OrderStatus.CANCELLED) {
      const closedIntent = await closeActivePaymentIntent(tx, {
        orderId: order.id,
        status: "CANCELLED",
        actor: { id: actor.id, name: actor.name },
        eventType: "INTENT_CANCELLED_ORDER",
      });
      const latestIntent = closedIntent ?? await tx.paymentIntent.findFirst({
        where: { orderId: order.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { publicId: true },
      });
      if (latestIntent) {
        publicPaymentSignals.push({
          publicPaymentId: latestIntent.publicId,
          publicStatus: "CANCELLED",
          updatedAt: new Date().toISOString(),
          evidenceSubmitted: false,
        });
      }
    }

    // Khi chuyển trạng thái từ CANCELLED sang CREATED và cần tạo lại lệnh thanh toán
    if (
      order.orderStatus === OrderStatus.CANCELLED
      && data.toStatus === OrderStatus.CREATED
      && order.paymentStatus !== PaymentStatus.CASH
      && order.paymentStatus !== PaymentStatus.PAID
    ) {
      if (order.totalAmount === null) throw orderErrors.paymentAmountRequired();
      const previousIntent = await tx.paymentIntent.findFirst({
        where: { orderId: order.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { publicId: true },
      });
      try {
        // tạo lệnh thanh toán mới
        const replacementIntent = await createPaymentIntent(tx, {
          orderId: order.id,
          orderCode: order.orderCode,
          amount: order.totalAmount,
          actor: { id: actor.id, name: actor.name },
          eventType: "INTENT_REACTIVATED",
        }, { allowUnavailableForOrderCreation: true });
        if (replacementIntent) {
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
        }
        nextPaymentStatus = PaymentStatus.NOT_CONFIRMED;
      } catch (error) {
        if (error instanceof PaymentConfigurationError) throw orderErrors.defaultBankAccountRequired();
        throw error;
      }
    }

    // Khi chuyển trạng thái từ CANCELLED sang CREATED và không cần tạo lại lệnh thanh toán
    if (
      order.orderStatus === OrderStatus.CANCELLED
      && data.toStatus === OrderStatus.CREATED
      && (order.paymentStatus === PaymentStatus.CASH || order.paymentStatus === PaymentStatus.PAID)
    ) {
      const latestIntent = await tx.paymentIntent.findFirst({
        where: { orderId: order.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { publicId: true },
      });
      if (latestIntent) {
        publicPaymentSignals.push({
          publicPaymentId: latestIntent.publicId,
          publicStatus: order.paymentStatus,
          updatedAt: new Date().toISOString(),
          evidenceSubmitted: false,
        });
      }
    }

    // Cập nhật trạng thái đơn hàng
    const deliveredAt = data.toStatus === OrderStatus.DELIVERED
      ? (order.deliveredAt ?? new Date())
      : order.deliveredAt;
    const update = await tx.order.updateMany({
      where: { id: order.id, version: effectiveVersion },
      data: {
        orderStatus: data.toStatus,
        paymentStatus: nextPaymentStatus,
        deliveredAt,
        version: { increment: 1 },
      }
    });

    // Kiểm tra version conflict
    if (update.count === 0) {
      throw orderErrors.versionConflict();
    }

    // Xử lý DELIVERED
    if (data.toStatus === OrderStatus.DELIVERED && deliveredAt) {
      await tx.trackingToken.updateMany({
        where: { orderId: order.id, expiresAt: null, revokedAt: null },
        data: {
          expiresAt: new Date(deliveredAt.getTime() + TRACKING_EXPIRY_DAYS * 24 * 60 * 60 * 1000),
        },
      });
    }

    // Tạo log
    const log = await tx.orderStatusLog.create({
      data: {
        orderId: order.id,
        fromStatus: order.orderStatus,
        toStatus: data.toStatus,
        fromPayment: order.paymentStatus,
        toPayment: nextPaymentStatus,
        note: data.note,
        changedById: actor.id,
        oldDeliveryPersonId: order.deliveryPersonId,
        newDeliveryPersonId: order.deliveryPersonId,
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
      },
      select: { id: true },
    });

    // Tạo event
    const eventDrafts = deriveOrderNotificationEvents({
      order,
      input: { orderId: order.id, toStatus: data.toStatus, toPayment: nextPaymentStatus, note: data.note },
      changes: {
        statusChanged: true,
        paymentChanged: nextPaymentStatus !== order.paymentStatus,
        deliveryInfoChanged: false,
        deliveryPersonChanged: false,
      },
      actor: { id: actor.id, name: actor.name },
      logId: log.id,
    });

    // Chuẩn bị và tạo batch notification để gửi thông báo popup
    const notificationBatch = await prepareOrderNotifications(tx, eventDrafts);

    return {
      orderId: order.id,
      orderCode: order.orderCode,
      createdById: order.createdById,
      logId: log.id,
      typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
      recipients: notificationBatch.recipients,
      pushDeliveryIds: notificationBatch.pushDeliveryIds,
      version: order.version + 1,
      publicPaymentSignals,
    };
  });

  publishCommittedOrderMutation(actor, committed);
  committed.publicPaymentSignals.forEach((signal) => publishCommittedPublicPaymentSignal(signal));
  revalidatePath("/orders");
  revalidatePath(`/orders/${data.orderId}`);
  return { success: true as const, version: committed.version };
}
