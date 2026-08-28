import { NextRequest, NextResponse } from "next/server";
import { getPaymentHealthSnapshot, isAuthorizedPaymentWorkerRequest } from "@/modules/payments/workers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAuthorizedPaymentWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Yêu cầu không được phép." }, { status: 401 });
  }
  try {
    const health = await getPaymentHealthSnapshot();
    return NextResponse.json(health, {
      status: health.healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Không thể kiểm tra tình trạng hệ thống thanh toán." }, { status: 500 });
  }
}
