import { NextRequest, NextResponse } from "next/server";
import { getCurrentActor, hasPermission } from "@/modules/authz";
import { getOrderList } from "@/modules/orders/queries";
import { PERMISSIONS } from "@/permissions/registry";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";

export async function GET(request: NextRequest) {
  const actor = await getCurrentActor();
  if (!actor.isActive) {
    return NextResponse.json(
      { error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
      { status: 401 },
    );
  }
  if (!hasPermission(actor, PERMISSIONS.ORDER.VIEW)) {
    return NextResponse.json({ error: "Bạn không có quyền xem danh sách đơn hàng." }, { status: 403 });
  }
  const rateLimitResponse = await distributedRateLimitResponse({
    identifier: String(actor.id),
    route: "api:orders:list",
    limit: 200,
    windowSecs: 30,
  });
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const input = Object.fromEntries(request.nextUrl.searchParams.entries());
    const page = await getOrderList(actor, input);
    return NextResponse.json(page);
  } catch {
    return NextResponse.json(
      { error: "Không thể tải danh sách đơn hàng. Vui lòng thử lại." },
      { status: 400 },
    );
  }
}
