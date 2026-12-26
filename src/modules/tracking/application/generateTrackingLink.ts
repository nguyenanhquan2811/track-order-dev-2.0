import "server-only";

import { headers } from "next/headers";
import { OrderStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { AuthorizationError, buildOrderVisibilityWhere, requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { TRACKING_EXPIRY_DAYS } from "../constants";
import { createOpaqueTrackingToken } from "../server/token";
import { expiryAfterDelivery } from "../domain/expiry";
import { getConfiguredApplicationOrigin } from "@/infrastructure/appOrigin";
import { TRACKING_SCOPES } from "../domain/scopes";

export type GenerateTrackingLinkResult = {
  success: boolean;
  message?: string;
  link?: string;
  expiresAt?: string;
  error?: string;
};

async function applicationOrigin(): Promise<string> {
  const configured = getConfiguredApplicationOrigin();
  if (configured) return configured;
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const forwardedProtocol = requestHeaders.get("x-forwarded-proto");
  const protocol = forwardedProtocol === "https" ? "https" : "http";
  return `${protocol}://${host}`;
}

export async function generateTrackingLinkCommand(orderCodeInput: string): Promise<GenerateTrackingLinkResult> {
  try {
    const actor = await requireActor();
    const orderCode = orderCodeInput.trim().toUpperCase();
    if (!/^BH\d+(?:-KN\d+)?$/.test(orderCode)) return { success: false, error: "Mã đơn hàng không hợp lệ." };

    const order = await prisma.order.findFirst({
      where: {
        AND: [
          { orderCode },
          buildOrderVisibilityWhere(actor, "detail"),
        ],
      },
      select: { id: true, orderCode: true, orderStatus: true, deliveredAt: true, updatedAt: true, createdById: true, deliveryPersonId: true, parentOrderId: true },
    });
    if (!order) return { success: false, error: `Không tìm thấy đơn hàng "${orderCode}".` };
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.TRACKING.LINK_CREATE, order).allowed) {
      throw new AuthorizationError("Unauthorized", "UNAUTHORIZED", actor);
    }

    const deliveryTime = order.deliveredAt ?? (order.orderStatus === OrderStatus.DELIVERED ? order.updatedAt : null);
    const expiresAt = deliveryTime ? expiryAfterDelivery(deliveryTime) : null;
    if (expiresAt && expiresAt <= new Date()) {
      return { success: false, error: `Đơn hàng đã giao hơn ${TRACKING_EXPIRY_DAYS} ngày.` };
    }

    const { rawToken, tokenHash } = createOpaqueTrackingToken();
    const isComplaintChild = order.parentOrderId != null;
    await prisma.trackingToken.create({
      data: {
        tokenHash,
        orderId: order.id,
        createdById: actor.id,
        expiresAt,
        scopes: isComplaintChild
          ? [
              TRACKING_SCOPES.ORDER_STATUS,
              TRACKING_SCOPES.ORDER_DELIVERY,
              TRACKING_SCOPES.ORDER_PHOTOS,
            ]
          : [
              TRACKING_SCOPES.ORDER_STATUS,
              TRACKING_SCOPES.ORDER_DELIVERY,
              TRACKING_SCOPES.ORDER_PHOTOS,
              TRACKING_SCOPES.PAYMENT_VIEW,
              TRACKING_SCOPES.PAYMENT_EVIDENCE_CREATE,
            ],
      },
    });
    return {
      success: true,
      message: "Tạo link tra cứu thành công.",
      link: `${await applicationOrigin()}/track/${rawToken}`,
      expiresAt: expiresAt?.toISOString() ?? "",
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof AuthorizationError
        ? "Bạn không có quyền tạo link tra cứu."
        : "Không thể tạo link tra cứu. Vui lòng thử lại.",
    };
  }
}

export async function revokeTrackingLinksCommand(orderCodeInput: string) {
  try {
    const actor = await requireActor();
    const orderCode = orderCodeInput.trim().toUpperCase();
    const order = await prisma.order.findFirst({
      where: {
        AND: [
          { orderCode },
          buildOrderVisibilityWhere(actor, "detail"),
        ],
      },
      select: { id: true, createdById: true, deliveryPersonId: true },
    });
    if (!order) return { success: false as const, error: `Không tìm thấy đơn hàng “${orderCode}”.` };
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.TRACKING.LINK_REVOKE, order).allowed) {
      throw new AuthorizationError("Unauthorized", "UNAUTHORIZED", actor);
    }
    const result = await prisma.trackingToken.updateMany({
      where: { orderId: order.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return {
      success: true as const,
      message: "Thu hồi link tra cứu thành công.",
      revoked: result.count,
    };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof AuthorizationError
        ? "Bạn không có quyền thu hồi link tra cứu."
        : "Không thể thu hồi link. Vui lòng thử lại.",
    };
  }
}
