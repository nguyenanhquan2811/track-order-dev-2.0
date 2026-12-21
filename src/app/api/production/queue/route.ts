import { NextRequest } from "next/server";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { getProductionQueue } from "@/modules/orders/productionQueries";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

function parsePositiveInt(raw: string | null): number | undefined {
  if (raw === null || raw === "") return undefined;
  if (!/^[1-9]\d{0,9}$/.test(raw)) return undefined;
  const num = Number(raw);
  return num >= 1 && num <= 2_147_483_647 ? num : undefined;
}

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor();
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: String(actor.id),
      route: "api:production:queue",
      limit: 200,
      windowSecs: 30,
    });
    if (rateLimitResponse) return rateLimitResponse;

    const params = request.nextUrl.searchParams;
    const rawBefore = params.get("beforeOrderId");
    const beforeOrderId = parsePositiveInt(rawBefore);
    if (rawBefore !== null && rawBefore !== "" && beforeOrderId === undefined) {
      return apiError("Con trỏ phân trang không hợp lệ.", { status: 400 });
    }
    const rawLimit = params.get("limit");
    const parsedLimit = parsePositiveInt(rawLimit);
    const limit = parsedLimit !== undefined ? Math.min(50, parsedLimit) : undefined;

    const data = await getProductionQueue({
      ...(beforeOrderId !== undefined ? { beforeOrderId } : {}),
      ...(limit !== undefined ? { limit } : {}),
    });
    return apiSuccess({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      const status = error.code === "UNAUTHORIZED" ? 403 : 401;
      const message = status === 403
        ? "Bạn không có quyền xem hàng chờ sản xuất."
        : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
      return apiError(message, { status });
    }
    return apiError("Không thể tải thêm hàng chờ sản xuất. Vui lòng thử lại.", { status: 400 });
  }
}
