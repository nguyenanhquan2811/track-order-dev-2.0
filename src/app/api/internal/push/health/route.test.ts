import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), health: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/modules/notifications/push/internalAuth", () => ({
  isAuthorizedPushWorkerRequest: mocks.authorize,
}));
vi.mock("@/modules/notifications/push/health", () => ({
  getPushHealthSnapshot: mocks.health,
}));
vi.mock("@/infrastructure/httpRateLimit", () => ({
  distributedRateLimitResponse: mocks.rateLimit,
}));

import { GET } from "./route";

describe("internal push health route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.mockResolvedValue(null);
  });

  it("trả 503 độc lập khi cron/queue unhealthy", async () => {
    mocks.authorize.mockReturnValue(true);
    mocks.health.mockResolvedValue({ healthy: false, reasons: ["CRON_STALE"] });
    const response = await GET(new NextRequest("https://app.test/api/internal/push/health", {
      headers: { authorization: "Bearer secret" },
    }));

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("không lộ health data khi bearer sai", async () => {
    mocks.authorize.mockReturnValue(false);
    const response = await GET(new NextRequest("https://app.test/api/internal/push/health"));
    expect(response.status).toBe(401);
    expect(mocks.health).not.toHaveBeenCalled();
  });
});
