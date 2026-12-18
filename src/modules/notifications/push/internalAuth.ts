import "server-only";

import { timingSafeEqual } from "node:crypto";

export function isAuthorizedPushWorkerRequest(
  authorizationHeader: string | null,
  configuredSecret = process.env.PUSH_WORKER_SECRET,
): boolean {
  if (!configuredSecret || !authorizationHeader?.startsWith("Bearer ")) return false;
  const providedSecret = authorizationHeader.slice("Bearer ".length);
  const expected = Buffer.from(configuredSecret);
  const provided = Buffer.from(providedSecret);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
