import { NextRequest } from "next/server";
import { getCurrentActor } from "@/modules/authz";
import { getOrderList, getOrderListUpdates } from "@/modules/orders/queries";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export async function GET(request: NextRequest) {
  try {
    const actor = await getCurrentActor();
    if (!actor.isActive) {
      return apiError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", { status: 401 });
    }
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.LIST_VIEW, undefined).allowed) {
      return apiError("Bạn không có quyền xem danh sách đơn hàng.", { status: 403 });
    }
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: String(actor.id),
      route: "api:orders:list",
      limit: 200,
      windowSecs: 30,
    });
    if (rateLimitResponse) return rateLimitResponse;

    const input = Object.fromEntries(request.nextUrl.searchParams.entries());
    const ids = request.nextUrl.searchParams.get("ids");
    const result = ids !== null
      ? await getOrderListUpdates(actor, input, ids.split(","))
      : await getOrderList(actor, input);
    if (!result.success) {
      return apiError(result.error.message, {
        status: result.error.code === "ORDER_OPERATION_FAILED" ? 500 : 400,
      });
    }
    return apiSuccess({ message: result.message, data: result.data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return apiError("Không thể tải danh sách đơn hàng. Vui lòng thử lại.", { status: 400 });
  }
}
