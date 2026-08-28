import { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/infrastructure/getClientIp";
import { getPublicPaymentSnapshot } from "@/modules/payments/public";
import { TrackingLookupError } from "@/modules/tracking/queries";
import { readPublicTrackingBearer } from "@/modules/tracking/server/publicBearerToken";
import { consumePublicPaymentRateLimit } from "../rateLimit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  try {
    const rawToken = readPublicTrackingBearer(request.headers.get("authorization"));
    const rateLimit = await consumePublicPaymentRateLimit({
      rawToken,
      clientIp: getClientIp(request),
      route: "public:payments:snapshot",
      tokenLimit: 20,
      ipLimit: 120,
      windowSecs: 60,
    });
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Bạn thao tác quá nhanh. Vui lòng chờ một chút rồi thử lại." },
        {
          status: 429,
          headers: {
            ...headers,
            "Retry-After": String(Math.max(1, Math.ceil((rateLimit.resetAt.getTime() - Date.now()) / 1000))),
          },
        },
      );
    }
    return NextResponse.json(await getPublicPaymentSnapshot(rawToken), { headers });
  } catch (error) {
    if (error instanceof TrackingLookupError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers });
    }
    return NextResponse.json(
      { error: "Chưa thể tải thông tin thanh toán. Vui lòng thử lại sau." },
      { status: 500, headers },
    );
  }
}
