"use server";

import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { encryptOrderCode } from "@/lib/crypto";
import { headers } from "next/headers";

/** Số ngày sau khi giao thành công thì link hết hạn */
const EXPIRY_DAYS = 7;

type GenerateResult = {
  success: boolean;
  link?: string;
  expiresAt?: string; // ISO date string — hạn truy cập
  error?: string;
};

/**
 * Server action: tạo link tra cứu đơn hàng công khai.
 * - Kiểm tra session + permission
 * - Kiểm tra đơn hàng tồn tại
 * - Kiểm tra hạn (DELIVERED > 7 ngày → hết hạn)
 * - Mã hoá orderCode bằng AES-256-GCM
 * - Trả link + ngày hết hạn
 */
export async function generateTrackingLinkAction(
  orderCode: string
): Promise<GenerateResult> {
  // 1. Check session & permission
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Bạn chưa đăng nhập." };
  }
  if (
    !hasPermission(
      session.user.permissions,
      PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC
    )
  ) {
    return { success: false, error: "Bạn không có quyền tạo link tra cứu." };
  }

  // 2. Validate input
  const trimmed = orderCode.trim().toUpperCase();
  if (!trimmed) {
    return { success: false, error: "Vui lòng nhập mã đơn hàng." };
  }

  // 3. Check order exists
  const order = await prisma.order.findUnique({
    where: { orderCode: trimmed },
    select: {
      orderCode: true,
      orderStatus: true,
      updatedAt: true,
      slaDeadline: true,
    },
  });

  if (!order) {
    return { success: false, error: `Không tìm thấy đơn hàng "${trimmed}".` };
  }

  // 4. Check expiry: DELIVERED > 7 ngày → link không còn hiệu lực
  if (order.orderStatus === "DELIVERED") {
    const deliveredDate = order.updatedAt; // updatedAt = thời điểm chuyển DELIVERED
    const expiryDate = new Date(deliveredDate);
    expiryDate.setDate(expiryDate.getDate() + EXPIRY_DAYS);

    if (new Date() > expiryDate) {
      return {
        success: false,
        error: `Đơn hàng "${trimmed}" đã giao thành công hơn ${EXPIRY_DAYS} ngày. Link đã hết hạn.`,
      };
    }
  }

  // 5. Encrypt orderCode for public tracking link
  const token = encryptOrderCode(trimmed);

  // 6. Build link 
  const headersList = await headers();
  const host = headersList.get("host") || "localhost:3000";
  const protocol = headersList.get("x-forwarded-proto") || "http";
  const origin = `${protocol}://${host}`;
  const link = `${origin}/track/${encodeURIComponent(token)}`;

  // 7. Tính hạn truy cập
  let expiresAt: string;
  if (order.orderStatus === "DELIVERED") {
    const deliveredDate = order.updatedAt;
    const expiryDate = new Date(deliveredDate);
    expiryDate.setDate(expiryDate.getDate() + EXPIRY_DAYS);
    expiresAt = expiryDate.toISOString();
  } else {
    // Chưa giao → hạn = 7 ngày SAU KHI giao thành công (chưa xác định)
    expiresAt = ""; // sẽ hiển thị "7 ngày sau khi giao thành công"
  }

  return { success: true, link, expiresAt };
}
