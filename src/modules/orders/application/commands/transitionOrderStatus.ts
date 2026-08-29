import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { authorizeOrderStatusTransition } from "@/modules/authz/policies/orderCommands";
import { deriveOrderNotificationEvents } from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import {
  isOrderOperationFailure,
  orderErrors,
  orderResult,
  type OrderOperationFailure,
  type OrderOperationResult,
} from "../../domain/types";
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
import { logger } from "@/infrastructure/logger";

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
): Promise<OrderOperationFailure | null> {
  if (!order) return null;

  // Kiểm tra khi chuyển sang trạng thái PREPARED 
  if (toStatus === OrderStatus.PREPARED) {
    // và orderDelivery === DELIVERY
    if (order.orderDelivery === OrderDelivery.DELIVERY) {
      if (!order.deliveryAddress || !order.vehicleInfo || !order.deliveryPersonId) {
        if (!order.deliveryAddress) {
          return orderErrors.invalidStatusTransition("Thiếu địa chỉ giao hàng");
        }
        if (!order.vehicleInfo) {
          return orderErrors.invalidStatusTransition("Thiếu phương tiện giao hàng");
        }
        if (!order.deliveryPersonId) {
          return orderErrors.invalidStatusTransition("Thiếu người phụ trách giao hàng");
        }

      }
    } else if (!order.deliveryPersonId) {
      return orderErrors.invalidStatusTransition("Thiếu người phụ trách giao đơn");
    }
  }

  // Kiểm tra khi chuyển sang trạng thái DELIVERING
  if (toStatus === OrderStatus.DELIVERING) {
    const beforePhoto = await tx.deliveryPhoto.findFirst({
      where: { orderId: order.id, photoType: PhotoType.BEFORE_DELIVERY },
      select: { id: true },
    });
    if (!beforePhoto) {
      return orderErrors.invalidStatusTransition("Thiếu ảnh trước khi giao");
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
      return orderErrors.invalidStatusTransition("Thiếu ảnh giao hàng bắt buộc");
    }
  }

  return null;
}

// Xử lý chuyển trạng thái đơn hàng
export async function transitionOrderStatusCommand(
  input: unknown,
): Promise<OrderOperationResult<{ version: number }>> {
  const parsed = TransitionOrderStatusSchema.safeParse(input);
  if (!parsed.success) {
    return orderResult.failure({
      code: "INVALID_INPUT",
      message: "Thông tin chuyển trạng thái chưa hợp lệ. Vui lòng tải lại trang và thử lại.",
    });
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const committedResult = await prisma.$transaction(async (tx) => {
      const order = await lockOrderForMutation(tx, data.orderId);
      if (!order) return orderResult.failure(orderErrors.notFound());

      const authorization = authorizeOrderStatusTransition(actor, order, data.toStatus);
      if (!authorization.allowed) {
        return orderResult.failure(orderErrors.forbidden(authorization.reason));
      }

      const versionResult = resolveOrderMutationVersion({
        currentVersion: order.version,
        requestedVersion: data.version,
        semanticSnapshotMatches:
          data.expectedOrderStatus !== undefined &&
          order.orderStatus === data.expectedOrderStatus,
      });
      if (!versionResult.success) return versionResult;
      const effectiveVersion = versionResult.data;

      if (!isValidStatusTransition(order.orderStatus, data.toStatus, order.orderDelivery)) {
        return orderResult.failure(orderErrors.invalidStatusTransition());
      }

      if (
        (data.toStatus === OrderStatus.DELIVERING || data.toStatus === OrderStatus.DELIVERED) &&
        order.deliveryPersonId !== actor.id
      ) {
        return orderResult.failure(
          orderErrors.forbidden("⚠ Bạn không phải là tài xế được chỉ định để giao đơn này."),
        );
      }

      const evidenceFailure = await validateEvidence(tx, order, data.toStatus);
      if (evidenceFailure) return orderResult.failure(evidenceFailure);

      const reactivatingTransferPayment =
        order.orderStatus === OrderStatus.CANCELLED
        && data.toStatus === OrderStatus.CREATED
        && order.paymentStatus !== PaymentStatus.CASH
        && order.paymentStatus !== PaymentStatus.PAID;
      if (reactivatingTransferPayment && order.totalAmount === null) {
        return orderResult.failure(orderErrors.paymentAmountRequired());
      }

      const nextPaymentStatus = reactivatingTransferPayment
        ? PaymentStatus.NOT_CONFIRMED
        : order.paymentStatus;
      const deliveredAt = data.toStatus === OrderStatus.DELIVERED
        ? (order.deliveredAt ?? new Date())
        : order.deliveredAt;

      // Đây là mutation đầu tiên. Mọi lỗi nghiệp vụ phía trên đều đã trả Result,
      // nên conflict có thể trả Result mà không để transaction commit dở dang.
      const update = await tx.order.updateMany({
        where: { id: order.id, version: effectiveVersion },
        data: {
          orderStatus: data.toStatus,
          paymentStatus: nextPaymentStatus,
          deliveredAt,
          version: { increment: 1 },
        },
      });
      if (update.count === 0) return orderResult.failure(orderErrors.versionConflict());

      const publicPaymentSignals: PublicPaymentSignal[] = [];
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

      if (reactivatingTransferPayment && order.totalAmount !== null) {
        const previousIntent = await tx.paymentIntent.findFirst({
          where: { orderId: order.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { publicId: true },
        });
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
      }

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

      if (data.toStatus === OrderStatus.DELIVERED && deliveredAt) {
        await tx.trackingToken.updateMany({
          where: { orderId: order.id, expiresAt: null, revokedAt: null },
          data: {
            expiresAt: new Date(deliveredAt.getTime() + TRACKING_EXPIRY_DAYS * 24 * 60 * 60 * 1000),
          },
        });
      }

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
      const notificationBatch = await prepareOrderNotifications(tx, eventDrafts);

      return orderResult.success({
        mutation: {
          orderId: order.id,
          orderCode: order.orderCode,
          createdById: order.createdById,
          logId: log.id,
          typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
          recipients: notificationBatch.recipients,
          pushDeliveryIds: notificationBatch.pushDeliveryIds,
          version: order.version + 1,
        },
        publicPaymentSignals,
      });
    });

    if (!committedResult.success) return committedResult;
    const committed = committedResult.data;

    try {
      publishCommittedOrderMutation(actor, committed.mutation);
      committed.publicPaymentSignals.forEach((signal) => publishCommittedPublicPaymentSignal(signal));
      revalidatePath("/orders");
      revalidatePath(`/orders/${data.orderId}`);
    } catch (error) {
      logger.error("Order status changed but post-commit publication failed", {
        actorId: actor.id,
        orderId: data.orderId,
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
    }

    return orderResult.success(
      { version: committed.mutation.version },
      "Cập nhật trạng thái đơn hàng thành công.",
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return orderResult.failure(
        error.code === "UNAUTHENTICATED" ? orderErrors.unauthenticated() : orderErrors.forbidden(),
      );
    }
    if (error instanceof PaymentConfigurationError) {
      return orderResult.failure(orderErrors.defaultBankAccountRequired());
    }
    if (isOrderOperationFailure(error)) return orderResult.failure(error);

    logger.error("Unexpected order status transition failure", {
      orderId: data.orderId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return orderResult.failure(orderErrors.operationFailed());
  }
}
