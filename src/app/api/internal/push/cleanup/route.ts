import { NextRequest, NextResponse } from "next/server";
import { cleanupPushData } from "@/modules/notifications/push/cleanup";
import { isAuthorizedPushWorkerRequest } from "@/modules/notifications/push/internalAuth";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { pruneExpiredRateLimitBuckets } from "@/infrastructure/distributedRateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!isAuthorizedPushWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Yêu cầu không được phép." }, { status: 401 });
  }
  const rateLimitResponse = await distributedRateLimitResponse({
    identifier: "authorized-worker",
    route: "internal:push:cleanup",
    limit: 2,
    windowSecs: 60,
  });
  if (rateLimitResponse) return rateLimitResponse;
  try {
    const [pushCleanup, deletedRateLimitBuckets] = await Promise.all([
      cleanupPushData(),
      pruneExpiredRateLimitBuckets(),
    ]);
    return NextResponse.json({ ...pushCleanup, deletedRateLimitBuckets });
  } catch {
    return NextResponse.json({ error: "Không thể dọn dữ liệu thông báo." }, { status: 500 });
  }
}
