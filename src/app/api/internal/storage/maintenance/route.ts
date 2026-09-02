import { NextRequest } from "next/server";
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
    return apiSuccess(await runStorageMaintenance({ deadlineMs: 47_000 }));
  } catch {
    return apiError("Không thể thực hiện bảo trì dung lượng.", { status: 500 });
  }
}
