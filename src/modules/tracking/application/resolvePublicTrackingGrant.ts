import "server-only";

import { OrderStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { TRACKING_EXPIRY_DAYS } from "../constants";
import { effectiveTrackingExpiry } from "../domain/expiry";
import { parseTrackingScopes, type TrackingScope } from "../domain/scopes";
import { hashTrackingToken } from "../server/token";
import { publicResult } from "../domain/publicResult";

export function validatePublicTrackingToken(rawToken: string) {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(rawToken)) {
    return publicResult.failure(400, "Link theo dõi không hợp lệ hoặc đã bị thay đổi.");
  }
  return publicResult.success(rawToken, "Link theo dõi hợp lệ.");
}

export async function resolvePublicTrackingGrant(
  rawTokenInput: string,
  requiredScope: TrackingScope,
) {
  const validated = validatePublicTrackingToken(rawTokenInput);
  if (!validated.success) return validated;
  const rawToken = validated.data;
  try {
    const token = await prisma.trackingToken.findUnique({
    where: { tokenHash: hashTrackingToken(rawToken) },
    select: {
      id: true,
      orderId: true,
      expiresAt: true,
      revokedAt: true,
      scopes: true,
      order: {
        select: {
          orderStatus: true,
          deliveredAt: true,
          updatedAt: true,
        },
      },
    },
  });
    if (!token || token.revokedAt) {
      return publicResult.failure(404, "Không tìm thấy đơn hàng hoặc link đã bị thu hồi.");
    }

    const deliveryTime = token.order.deliveredAt
      ?? (token.order.orderStatus === OrderStatus.DELIVERED ? token.order.updatedAt : null);
    const effectiveExpiry = effectiveTrackingExpiry(token.expiresAt, deliveryTime);
    if (effectiveExpiry && effectiveExpiry <= new Date()) {
      return publicResult.failure(
        410,
        `Link đã hết hạn sau ${TRACKING_EXPIRY_DAYS} ngày kể từ khi giao hàng.`,
      );
    }

    const scopes = parseTrackingScopes(token.scopes);
    if (!scopes.includes(requiredScope)) {
      return publicResult.failure(404, "Link không có quyền truy cập nội dung này.");
    }

    return publicResult.success({
      tokenId: token.id,
      orderId: token.orderId,
      scopes,
      expiresAt: effectiveExpiry,
    }, "Xác thực link theo dõi thành công.");
  } catch {
    return publicResult.failure(500, "Không thể xác thực link theo dõi. Vui lòng thử lại.");
  }
}
