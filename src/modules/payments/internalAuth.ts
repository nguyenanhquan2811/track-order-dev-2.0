import "server-only";

import { timingSafeEqual } from "node:crypto";

export function isAuthorizedPaymentWorkerRequest(
  authorizationHeader: string | null,
  configuredSecrets: string | readonly string[] | undefined = [
    process.env.PAYMENT_WORKER_SECRET,
    process.env.CRON_SECRET,
  ].filter((secret): secret is string => Boolean(secret)),
): boolean {
  if (!authorizationHeader?.startsWith("Bearer ")) return false;
  const secrets = (Array.isArray(configuredSecrets) ? configuredSecrets : [configuredSecrets])
    .filter((secret): secret is string => Boolean(secret));
  if (secrets.length === 0) return false;
  const provided = Buffer.from(authorizationHeader.slice("Bearer ".length), "utf8");
  return secrets.some((secret) => {
    const expected = Buffer.from(secret, "utf8");
    return expected.length === provided.length && timingSafeEqual(expected, provided);
  });
}
