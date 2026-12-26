import { NextRequest } from "next/server";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { getMyWork, type DashboardWorkInput } from "@/modules/orders/queries";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

const GROUPS = new Set(["needs", "waiting", "done"]);
const SLA_GROUPS = new Set(["overdue", "due-soon", "outside-window", "unavailable"]);
const STAGES = new Set([
  "CREATED",
  "PREPARING",
  "AWAITING_CUT_ORDER",
  "CUT_ORDER_CUTTING",
  "CUT_ORDER_PULLING",
  "CUTTING",
  "PULLING",
  "STOCK_READY",
  "DISPATCH",
  "START",
  "FINISH",
  "PICKUP",
  "COORDINATION",
  "COMPLAINT_CREATED",
  "COMPLAINT_INVESTIGATING",
  "COMPLAINT_INFORMED",
]);

function parsePositiveInt(raw: string | null): number | undefined {
  if (raw === null || raw === "") return undefined;
  if (!/^[1-9]\d{0,9}$/.test(raw)) return undefined;
  const num = Number(raw);
  return num >= 1 && num <= 2_147_483_647 ? num : undefined;
}

function parseTaskParams(params: URLSearchParams): DashboardWorkInput {
  const rawGroup = params.get("group");
  const group = rawGroup && GROUPS.has(rawGroup)
    ? (rawGroup as DashboardWorkInput["group"])
    : "needs";
  const rawStage = params.get("stage");
  const rawSla = params.get("sla");
  const rawSort = params.get("sort");
  const rawQ = params.get("q")?.trim().slice(0, 64);

  return {
    group,
    q: rawQ || undefined,
    stage: group !== "done" && rawStage && STAGES.has(rawStage)
      ? (rawStage as DashboardWorkInput["stage"])
      : undefined,
    sla: group !== "done" && rawSla && SLA_GROUPS.has(rawSla)
      ? (rawSla as DashboardWorkInput["sla"])
      : undefined,
    ...(rawSort === "newest" || rawSort === "oldest" ? { sort: rawSort } : {}),
    cursor: parsePositiveInt(params.get("cursor")),
  };
}

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor();
    const rateLimitResponse = await distributedRateLimitResponse({
      identifier: String(actor.id),
      route: "api:tasks:list",
      limit: 200,
      windowSecs: 30,
    });
    if (rateLimitResponse) return rateLimitResponse;

    const input = parseTaskParams(request.nextUrl.searchParams);
    const data = await getMyWork(input);
    return apiSuccess({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      const status = error.code === "UNAUTHORIZED" ? 403 : 401;
      const message = status === 403
        ? "Bạn không có quyền xem công việc."
        : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
      return apiError(message, { status });
    }
    return apiError("Không thể tải thêm công việc. Vui lòng thử lại.", { status: 400 });
  }
}
