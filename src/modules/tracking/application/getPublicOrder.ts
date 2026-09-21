import "server-only";

import { PhotoType } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { signPhotoPaths } from "@/modules/orders/server/photoUrls";
import { TRACKING_SCOPES } from "../domain/scopes";
import { hashTrackingToken } from "../server/token";
import { resolvePublicTrackingGrant } from "./resolvePublicTrackingGrant";
import { publicResult } from "../domain/publicResult";

export async function getPublicOrderByToken(rawToken: string) {
  const grantResult = await resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.ORDER_STATUS);
  if (!grantResult.success) return grantResult;
  const grant = grantResult.data;
  const canViewPhotos = grant.scopes.includes(TRACKING_SCOPES.ORDER_PHOTOS);
  try {
    const token = await prisma.trackingToken.findUnique({
    where: { tokenHash: hashTrackingToken(rawToken) },
    select: {
      revokedAt: true,
      order: {
        select: {
          orderCode: true, orderStatus: true, customerName: true, deliveryAddress: true, slaDeadline: true,
          deliveryPerson: { select: { name: true } },
          photos: canViewPhotos ? {
            where: { photoType: { in: [PhotoType.AFTER_DELIVERY, PhotoType.RECEIPT] } },
            select: { id: true, filePath: true, thumbnailPath: true },
            orderBy: { createdAt: "asc" },
          } : false,
        },
      },
    },
  });
    if (!token || token.revokedAt) {
      return publicResult.failure(404, "Không tìm thấy đơn hàng hoặc link đã bị thu hồi.");
    }
    const photosResult = canViewPhotos
      ? await signPhotoPaths(token.order.photos, grant.expiresAt)
      : null;
    if (photosResult && !photosResult.success) {
      return publicResult.failure(503, photosResult.error.message);
    }
    return publicResult.success({
      orderCode: token.order.orderCode,
      orderStatus: token.order.orderStatus,
      customerName: token.order.customerName,
      deliveryPerson: grant.scopes.includes(TRACKING_SCOPES.ORDER_DELIVERY) ? token.order.deliveryPerson : null,
      deliveryAddress: grant.scopes.includes(TRACKING_SCOPES.ORDER_DELIVERY) ? token.order.deliveryAddress : null,
      deadline: token.order.slaDeadline,
      photos: photosResult?.data ?? [],
      expiresAt: grant.expiresAt,
    }, "Tải thông tin theo dõi đơn hàng thành công.");
  } catch {
    return publicResult.failure(500, "Không thể tải thông tin đơn hàng. Vui lòng thử lại.");
  }
}
