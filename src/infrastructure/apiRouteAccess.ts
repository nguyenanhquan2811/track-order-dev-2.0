export type ApiRouteAccess = "not-api" | "auth" | "public" | "internal" | "protected";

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
  return "protected";
}
