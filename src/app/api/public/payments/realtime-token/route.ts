import { NextRequest } from "next/server";
import { getClientIp } from "@/infrastructure/getClientIp";
import { getPublicPaymentRealtimeCredentials } from "@/modules/payments/public";
import { TrackingLookupError } from "@/modules/tracking/queries";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../rateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  try {
    const rawToken = readPublicTrackingBearer(request.headers.get("authorization"));
    const rateLimit = await consumePublicPaymentRateLimit({
      rawToken,
      clientIp: getClientIp(request),
      route: "public:payments:realtime-token",
      tokenLimit: 12,
      ipLimit: 60,
      windowSecs: 60,
    });
    if (!rateLimit.allowed) {
      return apiError(
        "Bạn thao tác quá nhanh. Vui lòng chờ một chút rồi thử lại.",
        { status: 429, headers },
      );
    }
    return apiSuccess(await getPublicPaymentRealtimeCredentials(rawToken), { headers });
  } catch (error) {
    if (error instanceof TrackingLookupError) {
      return apiError(error.message, { status: error.status, headers });
    }
    return apiError(
      "Chưa thể kết nối cập nhật thanh toán trực tiếp.",
      { status: 500, headers },
    );
  }
}
