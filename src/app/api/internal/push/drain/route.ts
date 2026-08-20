import { NextRequest, NextResponse } from "next/server";
import { drainPushOutbox } from "@/modules/notifications/push/drainPushOutbox";
import { isAuthorizedPushWorkerRequest } from "@/modules/notifications/push/internalAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!isAuthorizedPushWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await drainPushOutbox({
      source: "cron",
      maxDeliveries: 50,
      concurrency: 8,
      timeBudgetMs: 45_000,
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Push drain failed" }, { status: 500 });
  }
}
