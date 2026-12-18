import { NextRequest } from "next/server";
import { getClientIp } from "@/infrastructure/getClientIp";
import { getPublicPaymentSnapshot } from "@/modules/payments/public";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../rateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  try {
    const bearer = readPublicTrackingBearer(request.headers.get("authorization"));
    if (!bearer.success) return apiError(bearer.error.message, { status: bearer.error.status, headers });
    const rawToken = bearer.data;
    const rateLimit = await consumePublicPaymentRateLimit({
      rawToken,
      clientIp: getClientIp(request),
      route: "public:payments:snapshot",
      tokenLimit: 20,
      ipLimit: 120,
      windowSecs: 60,
    });
    if (!rateLimit.allowed) {
      return apiError(
        "Bạn thao tác quá nhanh. Vui lòng chờ một chút rồi thử lại.",
        {
          status: 429,
          headers: {
            ...headers,
            "Retry-After": String(Math.max(1, Math.ceil((rateLimit.resetAt.getTime() - Date.now()) / 1000))),
          },
        },
      );
    }
    const result = await getPublicPaymentSnapshot(rawToken);
    if (!result.success) return apiError(result.error.message, { status: result.error.status, headers });
    return apiSuccess({ message: result.message, ...result.data }, { headers });
  } catch {
    return apiError(
      "Chưa thể tải thông tin thanh toán. Vui lòng thử lại sau.",
      { status: 500, headers },
    );
  }
}
