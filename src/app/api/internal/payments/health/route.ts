import { NextRequest } from "next/server";
import { getPaymentHealthSnapshot, isAuthorizedPaymentWorkerRequest } from "@/modules/payments/workers";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    if (!isAuthorizedPaymentWorkerRequest(request.headers.get("authorization"))) {
      return apiError("Yêu cầu không được phép.", { status: 401 });
    }
    const health = await getPaymentHealthSnapshot();
    return apiSuccess(health, {
      status: health.healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return apiError("Không thể kiểm tra tình trạng hệ thống thanh toán.", { status: 500 });
  }
}
