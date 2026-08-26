import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), drain: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/modules/notifications/push/internalAuth", () => ({
  isAuthorizedPushWorkerRequest: mocks.authorize,
}));
vi.mock("@/modules/notifications/push/drainPushOutbox", () => ({
  drainPushOutbox: mocks.drain,
}));
vi.mock("@/infrastructure/httpRateLimit", () => ({
  distributedRateLimitResponse: mocks.rateLimit,
}));

import { POST } from "./route";

describe("internal push drain route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.mockResolvedValue(null);
    mocks.drain.mockResolvedValue({ claimed: 0, sent: 0, durationMs: 1 });
  });

  it("từ chối request không có worker secret hợp lệ", async () => {
    mocks.authorize.mockReturnValue(false);
    const response = await POST(new NextRequest("https://app.test/api/internal/push/drain", {
      method: "POST",
    }));
    expect(response.status).toBe(401);
    expect(mocks.drain).not.toHaveBeenCalled();
  });

  it("cron drain dùng đúng batch, concurrency và time budget", async () => {
    mocks.authorize.mockReturnValue(true);
    const response = await POST(new NextRequest("https://app.test/api/internal/push/drain", {
      method: "POST",
      headers: { authorization: "Bearer secret" },
    }));

    expect(response.status).toBe(200);
    expect(mocks.drain).toHaveBeenCalledWith({
      source: "cron",
      maxDeliveries: 50,
      concurrency: 8,
      timeBudgetMs: 45_000,
    });
  });

  it("không chạy worker khi distributed limiter từ chối", async () => {
    mocks.authorize.mockReturnValue(true);
    mocks.rateLimit.mockResolvedValue(new Response(null, { status: 429 }));
    const response = await POST(new NextRequest("https://app.test/api/internal/push/drain", {
      method: "POST",
      headers: { authorization: "Bearer secret" },
    }));

    expect(response.status).toBe(429);
    expect(mocks.drain).not.toHaveBeenCalled();
  });
});
