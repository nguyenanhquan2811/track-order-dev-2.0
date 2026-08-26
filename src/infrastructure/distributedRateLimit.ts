import "server-only";

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";

export interface DistributedRateLimitInput {
  identifier: string;
  route: string;
  limit: number;
  windowSecs: number;
}

interface RateLimitRow {
  count: number;
  resetAt: Date;
}

export async function consumeDistributedRateLimit(input: DistributedRateLimitInput) {
  const now = new Date();
  const newResetAt = new Date(now.getTime() + input.windowSecs * 1000);
  const key = createHash("sha256").update(`${input.route}:${input.identifier}`).digest("hex");
  const rows = await prisma.$queryRaw<RateLimitRow[]>(Prisma.sql`
    INSERT INTO "rate_limit_buckets" ("key", "count", "resetAt", "updatedAt")
    VALUES (${key}, 1, ${newResetAt}, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "rate_limit_buckets"."resetAt" <= ${now} THEN 1
        ELSE "rate_limit_buckets"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "rate_limit_buckets"."resetAt" <= ${now} THEN ${newResetAt}
        ELSE "rate_limit_buckets"."resetAt"
      END,
      "updatedAt" = ${now}
    RETURNING "count", "resetAt"
  `);
  const row = rows[0];
  const count = row?.count ?? input.limit + 1;
  return {
    allowed: count <= input.limit,
    remaining: Math.max(0, input.limit - count),
    resetAt: row?.resetAt ?? newResetAt,
  };
}

export async function pruneExpiredRateLimitBuckets(now = new Date()): Promise<number> {
  const result = await prisma.rateLimitBucket.deleteMany({
    where: { resetAt: { lt: now } },
  });
  return result.count;
}
