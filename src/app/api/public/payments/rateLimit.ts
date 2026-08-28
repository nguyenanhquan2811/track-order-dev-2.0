import { createHash } from "node:crypto";
import { consumeDistributedRateLimit } from "@/infrastructure/distributedRateLimit";

export async function consumePublicPaymentRateLimit(input: {
  route: string;
  rawToken: string;
  clientIp: string;
  tokenLimit: number;
  ipLimit: number;
  windowSecs: number;
}) {
  const tokenKey = createHash("sha256").update(input.rawToken).digest("hex").slice(0, 24);
  const [tokenResult, ipResult] = await Promise.all([
    consumeDistributedRateLimit({
      identifier: tokenKey,
      route: `${input.route}:token`,
      limit: input.tokenLimit,
      windowSecs: input.windowSecs,
    }),
    consumeDistributedRateLimit({
      identifier: input.clientIp,
      route: `${input.route}:ip`,
      limit: input.ipLimit,
      windowSecs: input.windowSecs,
    }),
  ]);
  return {
    allowed: tokenResult.allowed && ipResult.allowed,
    resetAt: new Date(Math.max(tokenResult.resetAt.getTime(), ipResult.resetAt.getTime())),
  };
}
