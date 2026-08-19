import { NextResponse } from "next/server";
import { requireActor } from "@/modules/authz";
import { createRealtimeCredentials } from "@/lib/crypto";

export async function GET() {
  const actor = await requireActor();

  const credentials = createRealtimeCredentials(
    actor.id,
    actor.permissions,
  );

  if (!credentials) {
    return NextResponse.json(
      { error: "SUPABASE_JWT_SECRET is not configured" },
      { status: 503 },
    );
  }

  return NextResponse.json(credentials, {
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}
