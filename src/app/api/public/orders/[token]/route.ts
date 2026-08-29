import { NextRequest } from "next/server";
import { consumeDistributedRateLimit } from "@/infrastructure/distributedRateLimit";
import { getClientIp } from "@/infrastructure/getClientIp";
import { getPublicOrderByToken, TrackingLookupError } from "@/modules/tracking/queries";
import { PUBLIC_TRACKING_RATE_LIMIT } from "@/modules/tracking/constants";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const rateLimit = await consumeDistributedRateLimit({
      identifier: getClientIp(request),
      route: "public:order:lookup",
      ...PUBLIC_TRACKING_RATE_LIMIT,
    });
    const rateHeaders = {
      "X-RateLimit-Remaining": String(rateLimit.remaining),
      "X-RateLimit-Reset": String(Math.ceil(rateLimit.resetAt.getTime() / 1000)),
      "Cache-Control": "no-store",
    };
    if (!rateLimit.allowed) {
      return apiError(
        "Quá nhiều yêu cầu. Vui lòng thử lại sau.",
        {
          status: 429,
          headers: {
            ...rateHeaders,
            "Retry-After": String(Math.max(1, Math.ceil((rateLimit.resetAt.getTime() - Date.now()) / 1000))),
          },
        },
      );
    }

    const { token: rawToken } = await params;
    const order = await getPublicOrderByToken(decodeURIComponent(rawToken));
    return apiSuccess({
      ...order,
      deadline: order.deadline.toISOString(),
      expiresAt: order.expiresAt?.toISOString() ?? null,
    }, { headers: rateHeaders });
  } catch (error) {
    if (error instanceof TrackingLookupError) {
      return apiError(error.message, { status: error.status, headers: { "Cache-Control": "no-store" } });
    }
    return apiError("Không thể tải thông tin đơn hàng. Vui lòng thử lại.", {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
