import { NextResponse } from "next/server";
import { auth } from "@/infrastructure/auth";
import { createRealtimeCredentials } from "@/lib/crypto";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!session.user.active) {
    return NextResponse.json({ error: "Account inactive" }, { status: 403 });
  }

  const credentials = createRealtimeCredentials(
    session.user.id,
    session.user.permissions,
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
