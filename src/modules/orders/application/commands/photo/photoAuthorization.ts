import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import type { Actor } from "@/modules/authz";
import { canActorAccessOrder, hasPermission } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { orderErrors } from "@/modules/orders/domain/types";

interface PhotoOrderContext {
  createdById: number;
  deliveryPersonId: number | null;
  orderStatus: OrderStatus;
  orderDelivery: OrderDelivery;
  paymentStatus: PaymentStatus;
}

export function assertPhotoMutationAllowed(
  actor: Actor,
  order: PhotoOrderContext,
  photoType: PhotoType,
): void {
  if (!canActorAccessOrder(actor, order)) {
    throw orderErrors.forbidden();
  }

  if (photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) {
    if (!hasPermission(actor, PERMISSIONS.PAYMENT.UPDATE)) {
      throw orderErrors.forbidden();
    }
    if (order.createdById !== actor.id && !hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE)) {
      throw orderErrors.forbidden();
    }
    if (order.paymentStatus === PaymentStatus.PAID) {
      throw orderErrors.paymentEvidenceLocked();
    }
    return;
  }

  if (!hasPermission(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY)) {
    throw orderErrors.forbidden();
  }
  if (order.deliveryPersonId !== actor.id) {
    throw orderErrors.forbidden();
  }

  if (photoType === PhotoType.BEFORE_DELIVERY && order.orderStatus !== OrderStatus.PREPARED) {
    throw orderErrors.beforeDeliveryPhotoNotAllowed();
  }
  if (
    (photoType === PhotoType.AFTER_DELIVERY || photoType === PhotoType.RECEIPT) &&
    order.orderStatus !== OrderStatus.DELIVERING &&
    !(order.orderDelivery === OrderDelivery.SELF_PICKUP && order.orderStatus === OrderStatus.PREPARED)
  ) {
    throw orderErrors.completionPhotoNotAllowed();
  }
}
