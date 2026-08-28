import "server-only";

import { OrderStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { TRACKING_EXPIRY_DAYS } from "../constants";
import { effectiveTrackingExpiry } from "../domain/expiry";
import { parseTrackingScopes, type TrackingScope } from "../domain/scopes";
import { hashTrackingToken } from "../server/token";

export class TrackingLookupError extends Error {
  constructor(public readonly status: 400 | 404 | 410, message: string) {
    super(message);
    this.name = "TrackingLookupError";
  }
}

export function validatePublicTrackingToken(rawToken: string): string {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(rawToken)) {
    throw new TrackingLookupError(400, "Link theo dõi không hợp lệ hoặc đã bị thay đổi.");
  }
  return rawToken;
}

export async function resolvePublicTrackingGrant(
  rawTokenInput: string,
  requiredScope: TrackingScope,
) {
  const rawToken = validatePublicTrackingToken(rawTokenInput);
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
    throw new TrackingLookupError(404, "Không tìm thấy đơn hàng hoặc link đã bị thu hồi.");
  }

  const deliveryTime = token.order.deliveredAt
    ?? (token.order.orderStatus === OrderStatus.DELIVERED ? token.order.updatedAt : null);
  const effectiveExpiry = effectiveTrackingExpiry(token.expiresAt, deliveryTime);
  if (effectiveExpiry && effectiveExpiry <= new Date()) {
    throw new TrackingLookupError(
      410,
      `Link đã hết hạn sau ${TRACKING_EXPIRY_DAYS} ngày kể từ khi giao hàng.`,
    );
  }

  const scopes = parseTrackingScopes(token.scopes);
  if (!scopes.includes(requiredScope)) {
    throw new TrackingLookupError(404, "Link không có quyền truy cập nội dung này.");
  }

  return {
    tokenId: token.id,
    orderId: token.orderId,
    scopes,
    expiresAt: effectiveExpiry,
  };
}

