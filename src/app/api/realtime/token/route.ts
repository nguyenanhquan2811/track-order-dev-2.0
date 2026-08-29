import { AuthorizationError, requireActor } from "@/modules/authz";
import { createRealtimeCredentials } from "@/lib/crypto";
import { getNotificationPage } from "@/modules/notifications/queries";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export async function GET() {
  try {
    const actor = await requireActor();
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: String(actor.id),
      route: "api:realtime:token",
      limit: 30,
      windowSecs: 60,
    });
    if (rateLimitResponse) return rateLimitResponse;
    const sessionVersion = actor.sessionVersion;
    const authorizationVersion = actor.authorizationVersion;
    if (typeof sessionVersion !== "number" || !Number.isInteger(sessionVersion) || sessionVersion < 0) {
      return apiError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", { status: 401 });
    }
    if (
      typeof authorizationVersion !== "number"
      || !Number.isInteger(authorizationVersion)
      || authorizationVersion < 0
    ) {
      return apiError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", { status: 401 });
    }

    const credentials = createRealtimeCredentials(
      actor.id,
      actor.permissions,
      sessionVersion,
      authorizationVersion,
    );

    if (!credentials) {
      return apiError("Kết nối cập nhật trực tiếp đang tạm gián đoạn.", { status: 503 });
    }

    // Piggyback snapshot vào request gia hạn token sẵn có để không tạo thêm
    // invocation định kỳ chỉ nhằm reconcile notification.
    const notificationSnapshot = await getNotificationPage(actor.id, { limit: 30 }, actor.permissions)
      .catch(() => undefined);

    return apiSuccess({
      ...credentials,
      ...(notificationSnapshot ? { notificationSnapshot } : {}),
    }, {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (error) {
    return apiError(
      error instanceof AuthorizationError
        ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
        : "Không thể kết nối cập nhật trực tiếp.",
      { status: error instanceof AuthorizationError ? 401 : 500 },
    );
  }
}
