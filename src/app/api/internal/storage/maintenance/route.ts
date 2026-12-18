import { NextRequest, NextResponse } from "next/server";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import {
  isAuthorizedStorageMaintenanceRequest,
  runStorageMaintenance,
} from "@/modules/storage-management/workers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    if (!isAuthorizedStorageMaintenanceRequest(request.headers.get("authorization"))) {
      return apiError("Yêu cầu không được phép.", { status: 401 });
    }
    const limited = await distributedRateLimitResponse({
      identifier: "authorized-worker",
      route: "internal:storage:maintenance",
      limit: 4,
      windowSecs: 60,
    });
    if (limited) return limited;
    const result = await runStorageMaintenance({ deadlineMs: 47_000 });
    const failed = result.verifications.some(run => run.lastError || run.failedCount > 0 ||
      run.status === "FAILED" || run.status === "PARTIAL");
    if (failed) {
      // Cron transport success must not conceal an unconfirmed deletion.
      return NextResponse.json({ ...result, success: false, error: result.message }, { status: 500 });
    }
    const pending = result.verifications.some(run => !run.complete);
    return apiSuccess(result, { status: pending ? 202 : 200 });
  } catch {
    return apiError("Không thể thực hiện bảo trì dung lượng.", { status: 500 });
  }
}
