import { NextRequest, NextResponse } from "next/server";
import { cleanupPushData } from "@/modules/notifications/push/cleanup";
import { isAuthorizedPushWorkerRequest } from "@/modules/notifications/push/internalAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!isAuthorizedPushWorkerRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await cleanupPushData());
  } catch {
    return NextResponse.json({ error: "Push cleanup failed" }, { status: 500 });
  }
}
