import { NextRequest, NextResponse } from "next/server";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { isAuthorizedPaymentWorkerRequest, processPaymentInboxBatch } from "@/modules/payments/workers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!isAuthorizedPaymentWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Yêu cầu không được phép." }, { status: 401 });
  }
  const limited = await distributedRateLimitResponse({
    identifier: "authorized-worker",
    route: "internal:payments:process",
    limit: 6,
    windowSecs: 60,
  });
  if (limited) return limited;
  try {
    return NextResponse.json(await processPaymentInboxBatch());
  } catch {
    return NextResponse.json({ error: "Không thể xử lý hàng đợi giao dịch thanh toán." }, { status: 500 });
  }
}

export const GET = POST;
