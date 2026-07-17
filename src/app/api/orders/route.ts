// API Route: GET /api/orders
// Dùng cho Client Component tải thêm đơn hàng (infinite scroll)

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/infrastructure/auth";
import { getOrders } from "@/modules/orders/queries";

export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;

    // Parse các filter giống page.tsx
    const params: Record<string, any> = {};
    if (searchParams.get("search"))        params.search        = searchParams.get("search");
    if (searchParams.get("ownByMe"))       params.ownByMe       = searchParams.get("ownByMe");
    if (searchParams.get("taskStatus"))    params.taskStatus    = searchParams.get("taskStatus");
    if (searchParams.get("status"))        params.status        = searchParams.get("status");
    if (searchParams.get("paymentStatus")) params.paymentStatus = searchParams.get("paymentStatus");
    if (searchParams.get("orderType"))     params.orderType     = searchParams.get("orderType");
    if (searchParams.get("startDate"))     params.startDate     = searchParams.get("startDate");
    if (searchParams.get("endDate"))       params.endDate       = searchParams.get("endDate");

    // Phân trang
    const skip  = parseInt(searchParams.get("skip")  ?? "0",  10);
    const limit = parseInt(searchParams.get("limit") ?? "30", 10);
    params.skip  = isNaN(skip)  ? 0  : skip;
    params.limit = isNaN(limit) ? 30 : limit;

    const result = await getOrders(params, session);

    return NextResponse.json(result);
  } catch (error: any) {
    if (error?.message === "FORBIDDEN") {
      return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
    }
    console.error("[API /api/orders] Error:", error);
    return NextResponse.json({ error: "INTERNAL_SERVER_ERROR" }, { status: 500 });
  }
}
