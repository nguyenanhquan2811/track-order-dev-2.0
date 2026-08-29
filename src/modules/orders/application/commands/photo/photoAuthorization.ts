import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import type { Actor } from "@/modules/authz";
import { canActorAccessOrder, hasPermission } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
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
  if (!canActorAccessOrder(actor, order)) {
    return orderResult.failure(orderErrors.forbidden());
  }

  if (photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) {
    if (!hasPermission(actor, PERMISSIONS.PAYMENT.UPDATE)) {
      return orderResult.failure(orderErrors.forbidden());
    }
    if (order.createdById !== actor.id && !hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE) && !hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)) {
      return orderResult.failure(orderErrors.forbidden());
    }
    if (order.paymentStatus === PaymentStatus.PAID) {
      return orderResult.failure(orderErrors.paymentEvidenceLocked());
    }
    return orderResult.success(null, "Được phép thay đổi ảnh thanh toán.");
  }

  if (!hasPermission(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY)) {
    return orderResult.failure(orderErrors.forbidden());
  }
  if (order.deliveryPersonId !== actor.id) {
    return orderResult.failure(orderErrors.forbidden());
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
