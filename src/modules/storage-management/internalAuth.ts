import "server-only";

import { timingSafeEqual } from "node:crypto";

export function isAuthorizedStorageMaintenanceRequest(
  authorizationHeader: string | null,
  configuredSecret = process.env.CRON_SECRET,
): boolean {
  if (!configuredSecret || !authorizationHeader?.startsWith("Bearer ")) return false;
  const expected = Buffer.from(configuredSecret, "utf8");
  const provided = Buffer.from(authorizationHeader.slice("Bearer ".length), "utf8");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
