import { NextRequest } from "next/server";
import { getPushHealthSnapshot } from "@/modules/notifications/push/health";
import { isAuthorizedPushWorkerRequest } from "@/modules/notifications/push/internalAuth";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    if (!isAuthorizedPushWorkerRequest(request.headers.get("authorization"))) {
      return apiError("Yêu cầu không được phép.", { status: 401 });
    }
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: "authorized-worker",
      route: "internal:push:health",
      limit: 60,
      windowSecs: 60,
    });
    if (rateLimitResponse) return rateLimitResponse;

    const health = await getPushHealthSnapshot();
    return apiSuccess(health, {
      status: health.healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return apiError("Không thể kiểm tra trạng thái thông báo.", { status: 500 });
  }
}
