import { NextRequest, NextResponse } from "next/server";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { isAuthorizedPaymentWorkerRequest, runPaymentRetention } from "@/modules/payments/workers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!isAuthorizedPaymentWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Yêu cầu không được phép." }, { status: 401 });
  }
  const limited = await distributedRateLimitResponse({
    identifier: "authorized-worker",
    route: "internal:payments:retention",
    limit: 2,
    windowSecs: 60,
  });
  if (limited) return limited;
  try {
    return NextResponse.json(await runPaymentRetention());
  } catch {
    return NextResponse.json({ error: "Không thể dọn dữ liệu thanh toán đã hết thời gian lưu trữ." }, { status: 500 });
  }
}

export const GET = POST;
