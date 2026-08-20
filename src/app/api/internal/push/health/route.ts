import { NextRequest, NextResponse } from "next/server";
import { getPushHealthSnapshot } from "@/modules/notifications/push/health";
import { isAuthorizedPushWorkerRequest } from "@/modules/notifications/push/internalAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!isAuthorizedPushWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const health = await getPushHealthSnapshot();
    return NextResponse.json(health, {
      status: health.healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Push health check failed" }, { status: 500 });
  }
}
