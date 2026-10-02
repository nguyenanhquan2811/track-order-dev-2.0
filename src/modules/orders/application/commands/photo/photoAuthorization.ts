import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { hasPermission, type Actor } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import {
  orderErrors,
  orderResult,
  type OrderOperationResult,
} from "@/modules/orders/domain/types";

interface PhotoOrderContext {
  createdById: number;
  deliveryPersonId: number | null;
  orderStatus: OrderStatus;
  orderDelivery: OrderDelivery;
  paymentStatus: PaymentStatus;
}

export function checkPhotoMutationAllowed(
  actor: Actor,
  order: PhotoOrderContext,
  photoType: PhotoType,
): OrderOperationResult<null> {
  if (photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) {
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.PAYMENT_PHOTO_UPLOAD, { ...order, photoKind: photoType }).allowed) {
      return orderResult.failure(orderErrors.forbidden());
    }
    if (order.paymentStatus === PaymentStatus.PAID) {
      return orderResult.failure(orderErrors.paymentEvidenceLocked());
    }
    return orderResult.success(null, "Được phép thay đổi ảnh thanh toán.");
  }

  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_PHOTO_UPLOAD, { ...order, photoKind: photoType }).allowed) {
    return orderResult.failure(orderErrors.forbidden());
  }

  if (hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)) {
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
