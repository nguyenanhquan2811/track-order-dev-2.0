import { NextRequest } from "next/server";
import { getCurrentActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { AUDIT_LOG_PAGE_SIZE, getAuditLogsPage } from "@/modules/audit/queries";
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
    const actor = await getCurrentActor();
    if (!actor.isActive) {
      return apiError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", { status: 401 });
    }
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.AUDIT.ORDER_HISTORY_VIEW, undefined).allowed) {
      return apiError("Bạn không có quyền xem lịch sử thay đổi đơn hàng.", { status: 403 });
    }
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: String(actor.id),
      route: "api:audit:list",
      limit: 120,
      windowSecs: 30,
    });
    if (rateLimitResponse) return rateLimitResponse;

    const params = request.nextUrl.searchParams;
    const rawCursor = params.get("cursor");
    const cursor = parsePositiveInt(rawCursor);
    if (rawCursor !== null && rawCursor !== "" && cursor === undefined) {
      return apiError("Con trỏ phân trang không hợp lệ.", { status: 400 });
    }
    const take = parsePositiveInt(params.get("take")) ?? AUDIT_LOG_PAGE_SIZE;
    const search = params.get("search")?.trim().slice(0, 100) || undefined;

    const result = await getAuditLogsPage({ search, cursor, take });
    return apiSuccess(
      {
        data: {
          logs: result.logs.map((log) => ({
            ...log,
            createdAt: log.createdAt.toISOString(),
          })),
          hasMore: result.hasMore,
          nextCursor: result.nextCursor,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return apiError("Không thể tải thêm lịch sử thay đổi. Vui lòng thử lại.", { status: 400 });
  }
}
