import "server-only";

type HeadersReader = Pick<Headers, "get">;

export function getConfiguredApplicationOrigin(): string | null {
  const explicitOrigin = [
    process.env.APP_URL,
    process.env.AUTH_URL,
    process.env.NEXTAUTH_URL,
  ].find((value): value is string => Boolean(value?.trim()))?.trim();

  const vercelHostname = (
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL
  )?.trim();

  const configured = explicitOrigin
    ?? (vercelHostname ? `https://${vercelHostname}` : undefined);

  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("A canonical application origin is required in production.");
    }
    return null;
  }

  const origin = new URL(configured).origin;
  if (process.env.NODE_ENV === "production" && !origin.startsWith("https://")) {
    throw new Error("The production application origin must use HTTPS.");
  }
  return origin;
}

export function isTrustedRequestHost(headers: HeadersReader): boolean {
  const configuredOrigin = getConfiguredApplicationOrigin();
  if (!configuredOrigin) return true;

  const expected = new URL(configuredOrigin);
  const requestHost = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!requestHost || requestHost.toLowerCase() !== expected.host.toLowerCase()) return false;

  const forwardedProtocol = headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return !forwardedProtocol || `${forwardedProtocol}:` === expected.protocol;
}
