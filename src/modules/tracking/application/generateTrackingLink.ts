import "server-only";

import { headers } from "next/headers";
import { OrderStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { AuthorizationError, buildOrderVisibilityWhere, requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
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
    const actor = await requirePermissionV2(PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC);
    const orderCode = orderCodeInput.trim().toUpperCase();
    if (!/^BH\d+$/.test(orderCode)) return { success: false, error: "Mã đơn hàng không hợp lệ." };

    const order = await prisma.order.findFirst({
      where: {
        AND: [
          { orderCode },
          buildOrderVisibilityWhere(actor),
        ],
      },
      select: { id: true, orderCode: true, orderStatus: true, deliveredAt: true, updatedAt: true },
    });
    if (!order) return { success: false, error: `Không tìm thấy đơn hàng "${orderCode}".` };

    const deliveryTime = order.deliveredAt ?? (order.orderStatus === OrderStatus.DELIVERED ? order.updatedAt : null);
    const expiresAt = deliveryTime ? expiryAfterDelivery(deliveryTime) : null;
    if (expiresAt && expiresAt <= new Date()) {
      return { success: false, error: `Đơn hàng đã giao hơn ${TRACKING_EXPIRY_DAYS} ngày.` };
    }

    const { rawToken, tokenHash } = createOpaqueTrackingToken();
    await prisma.trackingToken.create({
      data: {
        tokenHash,
        orderId: order.id,
        createdById: actor.id,
        expiresAt,
        scopes: [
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
    const actor = await requirePermissionV2(PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC);
    const orderCode = orderCodeInput.trim().toUpperCase();
    const order = await prisma.order.findFirst({
      where: {
        AND: [
          { orderCode },
          buildOrderVisibilityWhere(actor),
        ],
      },
      select: { id: true },
    });
    if (!order) return { success: false as const, error: `Không tìm thấy đơn hàng “${orderCode}”.` };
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
