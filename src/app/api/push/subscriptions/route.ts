import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthorizationError, requireActor } from "@/modules/authz";
import {
  deactivatePushSubscription,
  listPushSubscriptions,
  upsertPushSubscription,
} from "@/modules/notifications/push/subscriptions";

export const dynamic = "force-dynamic";

export function isSameOriginRequest(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  try {
    return new URL(origin).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthorizationError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Invalid push subscription", issues: error.issues },
      { status: 400 },
    );
  }
  return NextResponse.json({ error: "Push subscription request failed" }, { status: 500 });
}

function rejectCrossOrigin(request: NextRequest): NextResponse | null {
  if (isSameOriginRequest(request)) return null;
  return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
}

function rejectNonJson(request: NextRequest): NextResponse | null {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType === "application/json") return null;
  return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
}

export async function GET() {
  try {
    const actor = await requireActor();
    return NextResponse.json(
      { subscriptions: await listPushSubscriptions(actor.id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  const originError = rejectCrossOrigin(request);
  if (originError) return originError;
  const contentTypeError = rejectNonJson(request);
  if (contentTypeError) return contentTypeError;

  try {
    const actor = await requireActor();
    const subscription = await upsertPushSubscription(actor.id, await request.json());
    return NextResponse.json({ subscription });
  } catch (error) {
    return errorResponse(error);
  }
}

/** HTTP DELETE có semantics soft-deactivate; record và delivery history vẫn được giữ. */
export async function DELETE(request: NextRequest) {
  const originError = rejectCrossOrigin(request);
  if (originError) return originError;
  const contentTypeError = rejectNonJson(request);
  if (contentTypeError) return contentTypeError;

  try {
    const actor = await requireActor();
    return NextResponse.json(await deactivatePushSubscription(actor.id, await request.json()));
  } catch (error) {
    return errorResponse(error);
  }
}
