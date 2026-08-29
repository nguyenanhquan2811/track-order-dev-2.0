import "server-only";

import { prisma } from "@/infrastructure/db";
import { resolvePublicTrackingGrant } from "@/modules/tracking/application/resolvePublicTrackingGrant";
import { TRACKING_SCOPES } from "@/modules/tracking/domain/scopes";
import { createPublicPaymentRealtimeCredentials } from "../publicRealtime";
import { publicResult } from "@/modules/tracking/domain/publicResult";

export async function getPublicPaymentRealtimeCredentials(rawToken: string) {
  const grantResult = await resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_VIEW);
  if (!grantResult.success) return grantResult;
  const grant = grantResult.data;
  try {
    const intent = await prisma.paymentIntent.findFirst({
    where: { orderId: grant.orderId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { publicId: true },
  });
    if (!intent) {
      return publicResult.failure(404, "Đơn hàng chưa có thông tin thanh toán chuyển khoản.");
    }
    const credentials = createPublicPaymentRealtimeCredentials(intent.publicId);
    if (!credentials) {
      return publicResult.failure(404, "Cập nhật thanh toán trực tiếp chưa được bật.");
    }
    return publicResult.success(credentials, "Tạo thông tin kết nối thanh toán trực tiếp thành công.");
  } catch {
    return publicResult.failure(500, "Chưa thể kết nối cập nhật thanh toán trực tiếp.");
  }
}
