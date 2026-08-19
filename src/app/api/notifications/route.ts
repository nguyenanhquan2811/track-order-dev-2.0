import { NextRequest, NextResponse } from "next/server";
import { requireActor } from "@/modules/authz";
import { markNotificationsRead } from "@/modules/notifications/commands";
import { getNotificationPage } from "@/modules/notifications/queries";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor();
    const params = request.nextUrl.searchParams;
    const result = await getNotificationPage(actor.id, {
      limit: params.has("limit") ? Number(params.get("limit")) : undefined,
      cursor: params.has("cursor") ? Number(params.get("cursor")) : undefined,
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid request";
    const status = message.includes("Authentication required") ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireActor();
    return NextResponse.json(await markNotificationsRead(actor, await request.json()));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid request";
    const status = message.includes("Authentication required") ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
