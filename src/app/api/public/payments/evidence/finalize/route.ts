import { NextRequest } from "next/server";
import { getClientIp } from "@/infrastructure/getClientIp";
import { finalizePublicPaymentEvidence } from "@/modules/payments/public";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../../rateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  try {
    const bearer = readPublicTrackingBearer(request.headers.get("authorization"));
    if (!bearer.success) return apiError(bearer.error.message, { status: bearer.error.status, headers });
    const rawToken = bearer.data;
    const rateLimit = await consumePublicPaymentRateLimit({
      rawToken,
      clientIp: getClientIp(request),
      route: "public:payments:evidence:finalize",
      tokenLimit: 8,
      ipLimit: 40,
      windowSecs: 10 * 60,
    });
    if (!rateLimit.allowed) {
      return apiError(
        "Bạn thao tác quá nhiều lần. Vui lòng chờ rồi thử lại.",
        { status: 429, headers },
      );
    }
    const input = await request.json().catch(() => null);
    const result = await finalizePublicPaymentEvidence(rawToken, input);
    if (!result.success) return apiError(result.error.message, { status: result.error.status, headers });
    return apiSuccess({ message: result.message, ...result.data }, { headers });
  } catch {
    return apiError(
      "Chưa thể ghi nhận ảnh thanh toán. Vui lòng thử lại sau.",
      { status: 500, headers },
    );
  }
}
