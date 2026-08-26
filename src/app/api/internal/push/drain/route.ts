import { NextRequest, NextResponse } from "next/server";
import { drainPushOutbox } from "@/modules/notifications/push/drainPushOutbox";
import { isAuthorizedPushWorkerRequest } from "@/modules/notifications/push/internalAuth";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!isAuthorizedPushWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Yêu cầu không được phép." }, { status: 401 });
  }
  const rateLimitResponse = await distributedRateLimitResponse({
    identifier: "authorized-worker",
    route: "internal:push:drain",
    limit: 6,
    windowSecs: 60,
  });
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const result = await drainPushOutbox({
      source: "cron",
      maxDeliveries: 50,
      concurrency: 8,
      timeBudgetMs: 45_000,
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Không thể xử lý hàng đợi thông báo." }, { status: 500 });
  }
}
