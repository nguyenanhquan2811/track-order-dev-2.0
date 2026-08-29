import "server-only";

import { NextResponse } from "next/server";

/** JSON contract dùng chung tại mọi HTTP boundary chạy trên Vercel. */
export function apiSuccess<T extends object>(
  data: T,
  init?: ResponseInit,
): NextResponse<T & { success: true; message: string }> {
  return NextResponse.json({
    success: true,
    message: "Thao tác thành công.",
    ...data,
  }, init) as NextResponse<T & { success: true; message: string }>;
}

export function apiError(
  error: string,
  init: ResponseInit & { status: number },
): NextResponse<{ success: false; error: string }> {
  return NextResponse.json({ success: false, error }, init);
}
