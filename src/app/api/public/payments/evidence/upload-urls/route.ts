import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { getClientIp } from "@/infrastructure/getClientIp";
import { issuePublicEvidenceUploadUrls, PublicPaymentEvidenceError } from "@/modules/payments/public";
import { TrackingLookupError } from "@/modules/tracking/queries";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../../rateLimit";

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
      return NextResponse.json(
        { error: "Bạn đã yêu cầu tải ảnh quá nhiều lần. Vui lòng chờ rồi thử lại." },
        { status: 429, headers },
      );
    }
    const input = await request.json().catch(() => null);
    return NextResponse.json(
      { uploads: await issuePublicEvidenceUploadUrls(rawToken, input) },
      { headers },
    );
  } catch (error) {
    if (error instanceof TrackingLookupError || error instanceof PublicPaymentEvidenceError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers });
    }
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Thông tin ảnh không hợp lệ. Chỉ chọn tối đa 3 ảnh, mỗi ảnh không quá 5 MB." },
        { status: 400, headers },
      );
    }
    return NextResponse.json(
      { error: "Chưa thể chuẩn bị tải ảnh. Vui lòng thử lại sau." },
      { status: 500, headers },
    );
  }
}
