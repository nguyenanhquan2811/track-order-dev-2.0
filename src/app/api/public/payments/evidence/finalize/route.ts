import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { getClientIp } from "@/infrastructure/getClientIp";
import { finalizePublicPaymentEvidence, PublicPaymentEvidenceError } from "@/modules/payments/public";
import { TrackingLookupError } from "@/modules/tracking/queries";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../../rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  try {
    const rawToken = readPublicTrackingBearer(request.headers.get("authorization"));
    const rateLimit = await consumePublicPaymentRateLimit({
      rawToken,
      clientIp: getClientIp(request),
      route: "public:payments:evidence:finalize",
      tokenLimit: 8,
      ipLimit: 40,
      windowSecs: 10 * 60,
    });
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Bạn thao tác quá nhiều lần. Vui lòng chờ rồi thử lại." },
        { status: 429, headers },
      );
    }
    const input = await request.json().catch(() => null);
    return NextResponse.json(await finalizePublicPaymentEvidence(rawToken, input), { headers });
  } catch (error) {
    if (error instanceof TrackingLookupError || error instanceof PublicPaymentEvidenceError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers });
    }
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Thông tin gửi xác nhận không hợp lệ. Vui lòng kiểm tra ảnh và ghi chú." },
        { status: 400, headers },
      );
    }
    return NextResponse.json(
      { error: "Chưa thể ghi nhận ảnh thanh toán. Vui lòng thử lại sau." },
      { status: 500, headers },
    );
  }
}
