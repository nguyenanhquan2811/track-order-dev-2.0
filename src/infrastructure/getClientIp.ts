import "server-only";
import type { NextRequest } from "next/server";

/**
 * Extract the real client IP from a Next.js request.
 * Checks standard proxy headers in order of preference.
 */
export function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    '127.0.0.1'
  );
}
