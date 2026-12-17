import "server-only";

import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";
import { authorizeBusinessAction } from "./authorize-business-action.server";
import { BUSINESS_ACTIONS } from "./business-actions";
import type { AuthorizationSubject } from "./subject";

export interface DeliveryPhotoUploadCapabilities {
  canUploadAny: boolean;
  canUploadBefore: boolean;
  canUploadAfter: boolean;
  canUploadReceipt: boolean;
}

/**
 * Tính capability upload ảnh giao nhận cho chi tiết & màn xử lý đơn (E01–E03).
 * Giữ một nguồn chuẩn từ kernel business action và quyền UPDATE_INFOR.
 */
export function resolveDeliveryPhotoUploadCapabilities(
  subject: AuthorizationSubject,
  order: {
    createdById: number;
    deliveryPersonId: number | null;
    orderStatus: OrderStatus;
    orderDelivery: OrderDelivery;
    paymentStatus: PaymentStatus;
  },
  allowedTransitions: readonly OrderStatus[],
): DeliveryPhotoUploadCapabilities {
  const baseAllowed = authorizeBusinessAction(subject, BUSINESS_ACTIONS.ORDER.DELIVERY_PHOTO_UPLOAD, {
    ...order,
    photoKind: PhotoType.BEFORE_DELIVERY,
  }).allowed;

  const hasUpdateInfor = subject.permissions.includes(PERMISSIONS.ORDER.UPDATE_INFOR);
  const canOpenSection =
    baseAllowed &&
    (hasUpdateInfor
      ? order.orderStatus === OrderStatus.PREPARED ||
        order.orderStatus === OrderStatus.DELIVERING ||
        order.orderStatus === OrderStatus.DELIVERED
      : (order.orderStatus === OrderStatus.PREPARED || order.orderStatus === OrderStatus.DELIVERING) &&
        order.deliveryPersonId === subject.id);

  if (!canOpenSection) {
    return {
      canUploadAny: false,
      canUploadBefore: false,
      canUploadAfter: false,
      canUploadReceipt: false,
    };
  }

  const canUploadBefore =
    allowedTransitions.includes(OrderStatus.DELIVERING) ||
    (hasUpdateInfor &&
      (order.orderStatus === OrderStatus.DELIVERING || order.orderStatus === OrderStatus.DELIVERED));

  const canUploadAfter =
    allowedTransitions.includes(OrderStatus.DELIVERED) ||
    (hasUpdateInfor && order.orderStatus === OrderStatus.DELIVERED);

  const canUploadReceipt = canUploadAfter && order.orderDelivery !== OrderDelivery.SELF_PICKUP;

  return {
    canUploadAny: canUploadBefore || canUploadAfter || canUploadReceipt,
    canUploadBefore,
    canUploadAfter,
    canUploadReceipt,
  };
}
