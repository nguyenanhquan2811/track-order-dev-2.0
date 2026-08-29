import { NextRequest } from "next/server";
import { getCurrentActor, hasPermission } from "@/modules/authz";
import { getOrderList } from "@/modules/orders/queries";
import { PERMISSIONS } from "@/permissions/registry";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export async function GET(request: NextRequest) {
  try {
    const actor = await getCurrentActor();
    if (!actor.isActive) {
      return apiError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", { status: 401 });
    }
    if (!hasPermission(actor, PERMISSIONS.ORDER.VIEW)) {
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
    const result = await getOrderList(actor, input);
    if (!result.success) {
      return apiError(result.error.message, {
        status: result.error.code === "ORDER_OPERATION_FAILED" ? 500 : 400,
      });
    }
    return apiSuccess({ message: result.message, data: result.data });
  } catch {
    return apiError("Không thể tải danh sách đơn hàng. Vui lòng thử lại.", { status: 400 });
  }
}
