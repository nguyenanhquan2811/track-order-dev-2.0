import { NextRequest } from "next/server";
import { getClientIp } from "@/infrastructure/getClientIp";
import { issuePublicEvidenceUploadUrls } from "@/modules/payments/public";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../../rateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  try {
    const bearer = readPublicTrackingBearer(request.headers.get("authorization"));
    if (!bearer.success) return apiError(bearer.error.message, { status: bearer.error.status, headers });
    const rawToken = bearer.data;
    const rateLimit = await consumePublicPaymentRateLimit({
      rawToken,
      clientIp: getClientIp(request),
      route: "public:payments:evidence:upload-urls",
      tokenLimit: 5,
      ipLimit: 30,
      windowSecs: 10 * 60,
    });
    if (!rateLimit.allowed) {
      return apiError(
        "Bạn đã yêu cầu tải ảnh quá nhiều lần. Vui lòng chờ rồi thử lại.",
        { status: 429, headers },
      );
    }
    const input = await request.json().catch(() => null);
    const result = await issuePublicEvidenceUploadUrls(rawToken, input);
    if (!result.success) return apiError(result.error.message, { status: result.error.status, headers });
    return apiSuccess({ message: result.message, uploads: result.data }, { headers });
  } catch {
    return apiError(
      "Chưa thể chuẩn bị tải ảnh. Vui lòng thử lại sau.",
      { status: 500, headers },
    );
  }
}
