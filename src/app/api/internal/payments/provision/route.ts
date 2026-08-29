import { NextRequest } from "next/server";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import {
  isAuthorizedPaymentWorkerRequest,
  processPaymentProviderRequestBatch,
} from "@/modules/payments/workers";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    if (!isAuthorizedPaymentWorkerRequest(request.headers.get("authorization"))) {
      return apiError("Yêu cầu không được phép.", { status: 401 });
    }
    const limited = await distributedRateLimitResponse({
      identifier: "authorized-worker",
      route: "internal:payments:provision",
      limit: 6,
      windowSecs: 60,
    });
    if (limited) return limited;
    return apiSuccess(await processPaymentProviderRequestBatch());
  } catch {
    return apiError("Không thể chuẩn bị yêu cầu thanh toán payOS.", { status: 500 });
  }
}

export const GET = POST;
