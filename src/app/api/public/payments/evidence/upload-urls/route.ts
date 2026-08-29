import { NextRequest } from "next/server";
import { ZodError } from "zod";
import { getClientIp } from "@/infrastructure/getClientIp";
import { issuePublicEvidenceUploadUrls, PublicPaymentEvidenceError } from "@/modules/payments/public";
import { TrackingLookupError } from "@/modules/tracking/queries";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../../rateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  try {
    const rawToken = readPublicTrackingBearer(request.headers.get("authorization"));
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
    return apiSuccess(
      { uploads: await issuePublicEvidenceUploadUrls(rawToken, input) },
      { headers },
    );
  } catch (error) {
    if (error instanceof TrackingLookupError || error instanceof PublicPaymentEvidenceError) {
      return apiError(error.message, { status: error.status, headers });
    }
    if (error instanceof ZodError) {
      return apiError(
        "Thông tin ảnh không hợp lệ. Chỉ chọn tối đa 3 ảnh, mỗi ảnh không quá 5 MB.",
        { status: 400, headers },
      );
    }
    return apiError(
      "Chưa thể chuẩn bị tải ảnh. Vui lòng thử lại sau.",
      { status: 500, headers },
    );
  }
}
