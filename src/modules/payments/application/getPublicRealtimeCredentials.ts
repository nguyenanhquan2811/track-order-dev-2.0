import "server-only";

import { prisma } from "@/infrastructure/db";
import { resolvePublicTrackingGrant, TrackingLookupError } from "@/modules/tracking/application/resolvePublicTrackingGrant";
import { TRACKING_SCOPES } from "@/modules/tracking/domain/scopes";
import { createPublicPaymentRealtimeCredentials } from "../publicRealtime";

export async function getPublicPaymentRealtimeCredentials(rawToken: string) {
  const grant = await resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_VIEW);
  const intent = await prisma.paymentIntent.findFirst({
    where: { orderId: grant.orderId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { publicId: true },
  });
  if (!intent) {
    throw new TrackingLookupError(404, "Đơn hàng chưa có thông tin thanh toán chuyển khoản.");
  }
  const credentials = createPublicPaymentRealtimeCredentials(intent.publicId);
  if (!credentials) {
    throw new TrackingLookupError(404, "Cập nhật thanh toán trực tiếp chưa được bật.");
  }
  return credentials;
}
