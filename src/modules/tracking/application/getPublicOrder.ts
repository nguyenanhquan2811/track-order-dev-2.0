import "server-only";

import { PhotoType } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { signPhotoPaths } from "@/modules/orders/server/photoUrls";
import { TRACKING_SCOPES } from "../domain/scopes";
import { hashTrackingToken } from "../server/token";
import { resolvePublicTrackingGrant, TrackingLookupError } from "./resolvePublicTrackingGrant";

export { TrackingLookupError } from "./resolvePublicTrackingGrant";

export async function getPublicOrderByToken(rawToken: string) {
  const grant = await resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.ORDER_STATUS);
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
  if (!token || token.revokedAt) {
    throw new TrackingLookupError(404, "Không tìm thấy đơn hàng hoặc link đã bị thu hồi.");
  }
  const photos = grant.scopes.includes(TRACKING_SCOPES.ORDER_PHOTOS)
    ? await signPhotoPaths(token.order.photos)
    : [];
  return {
    orderCode: token.order.orderCode,
    orderStatus: token.order.orderStatus,
    customerName: token.order.customerName,
    deliveryPerson: grant.scopes.includes(TRACKING_SCOPES.ORDER_DELIVERY) ? token.order.deliveryPerson : null,
    deliveryAddress: grant.scopes.includes(TRACKING_SCOPES.ORDER_DELIVERY) ? token.order.deliveryAddress : null,
    deadline: token.order.slaDeadline,
    photos,
    expiresAt: grant.expiresAt,
  };
}
