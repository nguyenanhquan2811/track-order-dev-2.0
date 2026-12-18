import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ queryRaw: vi.fn(), deleteMany: vi.fn() }));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    rateLimitBucket: { deleteMany: mocks.deleteMany },
  },
}));

import {
  consumeDistributedRateLimit,
  pruneExpiredRateLimitBuckets,
} from "@/infrastructure/distributedRateLimit";

describe("distributed rate limit result", () => {
  beforeEach(() => mocks.queryRaw.mockReset());

  it("allows counts within the shared database limit", async () => {
    mocks.queryRaw.mockResolvedValue([{ count: 3, resetAt: new Date("2026-08-17T10:01:00Z") }]);
    await expect(consumeDistributedRateLimit({
      identifier: "192.0.2.1",
      route: "public:tracking:page",
      limit: 30,
      windowSecs: 60,
    })).resolves.toMatchObject({ allowed: true, remaining: 27 });
  });

  it("blocks counts beyond the limit", async () => {
    mocks.queryRaw.mockResolvedValue([{ count: 31, resetAt: new Date("2026-08-17T10:01:00Z") }]);
    await expect(consumeDistributedRateLimit({
      identifier: "192.0.2.1",
      route: "public:tracking:page",
      limit: 30,
      windowSecs: 60,
    })).resolves.toMatchObject({ allowed: false, remaining: 0 });
  });

  it("prunes expired buckets through the scheduled cleanup path", async () => {
    const now = new Date("2026-08-25T05:00:00.000Z");
    mocks.deleteMany.mockResolvedValue({ count: 12 });
    await expect(pruneExpiredRateLimitBuckets(now)).resolves.toBe(12);
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { resetAt: { lt: now } } });
  });
});
