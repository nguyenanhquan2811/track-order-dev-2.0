import { NextRequest, NextResponse } from "next/server";
import { getCurrentActor, hasPermission } from "@/modules/authz";
import { getOrderList } from "@/modules/orders/queries";
import { PERMISSIONS } from "@/permissions/registry";

export async function GET(request: NextRequest) {
  const actor = await getCurrentActor();
  if (!actor.isActive || !hasPermission(actor, PERMISSIONS.ORDER.VIEW)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const input = Object.fromEntries(request.nextUrl.searchParams.entries());
    const page = await getOrderList(actor, input);
    return NextResponse.json(page);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid request";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
