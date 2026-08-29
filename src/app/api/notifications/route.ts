import { NextRequest } from "next/server";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { markNotificationsRead } from "@/modules/notifications/commands";
import { getNotificationPage } from "@/modules/notifications/queries";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor();
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: String(actor.id),
      route: "api:notifications:list",
      limit: 120,
      windowSecs: 60,
    });
    if (rateLimitResponse) return rateLimitResponse;
    const params = request.nextUrl.searchParams;
    const result = await getNotificationPage(actor.id, {
      limit: params.has("limit") ? Number(params.get("limit")) : undefined,
      cursor: params.has("cursor") ? Number(params.get("cursor")) : undefined,
    }, actor.permissions);
    return apiSuccess(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof AuthorizationError ? 401 : 400;
    const message = status === 401
      ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
      : "Không thể tải thông báo. Vui lòng thử lại.";
    return apiError(message, { status });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireActor();
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: String(actor.id),
      route: "api:notifications:mark-read",
      limit: 60,
      windowSecs: 60,
    });
    if (rateLimitResponse) return rateLimitResponse;
    return apiSuccess(await markNotificationsRead(actor, await request.json()));
  } catch (error) {
    const status = error instanceof AuthorizationError ? 401 : 400;
    const message = status === 401
      ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
      : "Không thể cập nhật thông báo. Vui lòng thử lại.";
    return apiError(message, { status });
  }
}
