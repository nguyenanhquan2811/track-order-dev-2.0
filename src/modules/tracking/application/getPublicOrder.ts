import "server-only";

import { OrderStatus, PhotoType } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { signPhotoPaths } from "@/modules/orders/server/photoUrls";
import { TRACKING_EXPIRY_DAYS } from "../constants";
import { hashTrackingToken } from "../server/token";
import { effectiveTrackingExpiry } from "../domain/expiry";

export class TrackingLookupError extends Error {
  constructor(public readonly status: 400 | 404 | 410, message: string) {
    super(message);
    this.name = "TrackingLookupError";
  }
}

export async function getPublicOrderByToken(rawToken: string) {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(rawToken)) {
    throw new TrackingLookupError(400, "Link không hợp lệ hoặc đã bị thay đổi.");
  }
  const token = await prisma.trackingToken.findUnique({
    where: { tokenHash: hashTrackingToken(rawToken) },
    include: {
      order: {
        include: {
          deliveryPerson: { select: { name: true } },
          photos: {
            where: { photoType: { in: [PhotoType.AFTER_DELIVERY, PhotoType.RECEIPT] } },
            select: { id: true, filePath: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });
  if (!token || token.revokedAt || token.order.deletedAt) {
    throw new TrackingLookupError(404, "Không tìm thấy đơn hàng hoặc link đã bị thu hồi.");
  }

  const deliveryTime = token.order.deliveredAt ??
    (token.order.orderStatus === OrderStatus.DELIVERED ? token.order.updatedAt : null);
  const effectiveExpiry = effectiveTrackingExpiry(token.expiresAt, deliveryTime);
  if (effectiveExpiry && effectiveExpiry <= new Date()) {
    throw new TrackingLookupError(410, `Link đã hết hạn sau ${TRACKING_EXPIRY_DAYS} ngày kể từ khi giao hàng.`);
  }

  const scopes = Array.isArray(token.scopes)
    ? token.scopes.filter((scope): scope is string => typeof scope === "string")
    : [];
  if (!scopes.includes("order:status")) {
    throw new TrackingLookupError(404, "Link không có quyền xem trạng thái đơn hàng.");
  }
  const photos = scopes.includes("order:photos") ? await signPhotoPaths(token.order.photos) : [];
  return {
    orderCode: token.order.orderCode,
    orderStatus: token.order.orderStatus,
    customerName: token.order.customerName,
    deliveryPerson: scopes.includes("order:delivery") ? token.order.deliveryPerson : null,
    deliveryAddress: scopes.includes("order:delivery") ? token.order.deliveryAddress : null,
    deadline: token.order.slaDeadline,
    photos,
    expiresAt: effectiveExpiry,
  };
}
