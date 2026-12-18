import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthorizationError, requireActor } from "@/modules/authz";
import {
  deactivatePushSubscription,
  listPushSubscriptions,
  upsertPushSubscription,
} from "@/modules/notifications/push/subscriptions";
import { distributedRateLimitResponse } from "@/infrastructure/httpRateLimit";
import { apiError, apiSuccess } from "@/infrastructure/apiResponse";

export const dynamic = "force-dynamic";

async function limitActor(userId: number, operation: string): Promise<NextResponse | null> {
  return distributedRateLimitResponse({
    identifier: String(userId),
    route: `api:push-subscriptions:${operation}`,
    limit: 60,
    windowSecs: 60,
  });
}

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
    return apiError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", { status: 401 });
  }
  if (error instanceof ZodError) {
    return apiError("Thông tin đăng ký thông báo không hợp lệ.", { status: 400 });
  }
  return apiError("Không thể cập nhật thông báo đẩy. Vui lòng thử lại.", { status: 500 });
}

function rejectCrossOrigin(request: NextRequest): NextResponse | null {
  if (isSameOriginRequest(request)) return null;
  return apiError("Yêu cầu không hợp lệ. Vui lòng tải lại trang.", { status: 403 });
}

function rejectNonJson(request: NextRequest): NextResponse | null {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType === "application/json") return null;
  return apiError("Dữ liệu gửi lên không hợp lệ.", { status: 415 });
}

export async function GET() {
  try {
    const actor = await requireActor();
    const rateLimitResponse = await limitActor(actor.id, "list");
    if (rateLimitResponse) return rateLimitResponse;
    return apiSuccess(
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
    const rateLimitResponse = await limitActor(actor.id, "upsert");
    if (rateLimitResponse) return rateLimitResponse;
    const subscription = await upsertPushSubscription(actor.id, await request.json());
    return apiSuccess({ subscription });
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
    const rateLimitResponse = await limitActor(actor.id, "deactivate");
    if (rateLimitResponse) return rateLimitResponse;
    return apiSuccess(await deactivatePushSubscription(actor.id, await request.json()));
  } catch (error) {
    return errorResponse(error);
  }
}
