import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType, type OrderProductionCase } from "@prisma/client";
import type { Actor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS, type ProductionStage, type ProductionTrack } from "@/lib/authorization/business-actions";
import {
  orderErrors,
  orderResult,
  type OrderOperationResult,
} from "@/modules/orders/domain/types";

interface PhotoOrderContext {
  id?: number;
  createdById: number;
  deliveryPersonId: number | null;
  orderStatus: OrderStatus;
  orderDelivery: OrderDelivery;
  paymentStatus: PaymentStatus;
  parentOrderId?: number | null;
}

export function checkPhotoMutationAllowed(
  actor: Actor,
  order: PhotoOrderContext,
  photoType: PhotoType,
  activeCase: OrderProductionCase | null = null,
): OrderOperationResult<null> {
  if (photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) {
    if (order.parentOrderId !== null && order.parentOrderId !== undefined) {
      return orderResult.failure(orderErrors.forbidden("Đơn bù/đổi (KN) không áp dụng ảnh xác nhận thanh toán."));
    }
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.PAYMENT_PHOTO_UPLOAD, { ...order, photoKind: photoType }).allowed) {
      return orderResult.failure(orderErrors.forbidden());
    }
    if (order.paymentStatus === PaymentStatus.PAID) {
      return orderResult.failure(orderErrors.paymentEvidenceLocked());
    }
    return orderResult.success(null, "Được phép thay đổi ảnh thanh toán.");
  }

  if (photoType === PhotoType.WAREHOUSE_RECEIPT) {
    const orderId = order.id ?? activeCase?.orderId;
    if (!orderId || !activeCase || activeCase.closedAt !== null) {
      return orderResult.failure(orderErrors.forbidden("Chỉ có thể tải ảnh nhập kho khi đơn đang ở trạng thái Đang kéo."));
    }
    const allowed = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PRODUCTION.UPLOAD_RECEIPT, {
      kind: "record",
      record: {
        orderId,
        createdById: order.createdById,
        deliveryPersonId: order.deliveryPersonId,
        orderStatus: order.orderStatus,
        activeCase: {
          id: activeCase.id,
          orderId: activeCase.orderId,
          cycle: activeCase.cycle,
          stage: activeCase.stage as ProductionStage,
          nextTrack: (activeCase.nextTrack as ProductionTrack | null) ?? null,
          closedAt: null,
        },
      },
    }).allowed;
    if (!allowed) {
      return orderResult.failure(orderErrors.forbidden("Bạn không có quyền tải ảnh xác nhận nhập kho ở trạng thái này."));
    }
    return orderResult.success(null, "Được phép thay đổi ảnh xác nhận nhập kho.");
  }

  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_PHOTO_UPLOAD, { ...order, photoKind: photoType }).allowed) {
    return orderResult.failure(orderErrors.forbidden());
  }

  if (authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE, order).allowed) {
    const allowedStatuses: OrderStatus[] = [
      OrderStatus.PREPARED,
      OrderStatus.DELIVERING,
      OrderStatus.DELIVERED,
    ];
    if (!allowedStatuses.includes(order.orderStatus)) {
      return orderResult.failure(orderErrors.completionPhotoNotAllowed());
    }
    return orderResult.success(null, "Được phép thay đổi ảnh giao hàng.");
  }

  if (photoType === PhotoType.BEFORE_DELIVERY && order.orderStatus !== OrderStatus.PREPARED) {
    return orderResult.failure(orderErrors.beforeDeliveryPhotoNotAllowed());
  }
  if (
    (photoType === PhotoType.AFTER_DELIVERY || photoType === PhotoType.RECEIPT) &&
    order.orderStatus !== OrderStatus.DELIVERING &&
    !(order.orderDelivery === OrderDelivery.SELF_PICKUP && order.orderStatus === OrderStatus.PREPARED)
  ) {
    return orderResult.failure(orderErrors.completionPhotoNotAllowed());
  }
  return orderResult.success(null, "Được phép thay đổi ảnh giao hàng.");
}
