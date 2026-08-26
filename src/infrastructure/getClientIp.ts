import "server-only";
import type { NextRequest } from "next/server";

type HeadersReader = Pick<Headers, "get">;

export function getClientIpFromHeaders(headers: HeadersReader): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return (
    headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ??
    "127.0.0.1"
  );
}

/**
 * Extract the real client IP from a Next.js request.
 * Checks standard proxy headers in order of preference.
 */
export function getClientIp(request: NextRequest): string {
  return getClientIpFromHeaders(request.headers);
}
