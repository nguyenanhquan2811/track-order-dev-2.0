export type ApiRouteAccess =
  | "not-api"
  | "auth"
  | "public"
  | "internal"
  | "provider-webhook"
  | "protected";

const PROVIDER_WEBHOOK_PATHS = new Set([
  "/api/webhooks/payments/payos",
  "/api/webhooks/payments/sepay",
]);

function isPathWithin(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Proxy-level access classification. Route handlers remain responsible for
 * business authorization; this is only the outer authentication boundary.
 */
export function classifyApiRoute(pathname: string): ApiRouteAccess {
  if (!isPathWithin(pathname, "/api")) return "not-api";
  if (isPathWithin(pathname, "/api/auth")) return "auth";
  if (isPathWithin(pathname, "/api/public")) return "public";
  if (isPathWithin(pathname, "/api/internal")) return "internal";
  if (PROVIDER_WEBHOOK_PATHS.has(pathname)) return "provider-webhook";
  return "protected";
}
