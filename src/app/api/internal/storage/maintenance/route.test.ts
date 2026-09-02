import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), maintenance: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/modules/storage-management/workers", () => ({
  isAuthorizedStorageMaintenanceRequest: mocks.authorize,
  runStorageMaintenance: mocks.maintenance,
}));
vi.mock("@/infrastructure/httpRateLimit", () => ({
  distributedRateLimitResponse: mocks.rateLimit,
}));

import { POST } from "./route";

describe("internal storage maintenance route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.mockResolvedValue(null);
    mocks.maintenance.mockResolvedValue({ processed: 0, runId: null });
  });

  it("từ chối trước khi gọi worker nếu secret sai", async () => {
    mocks.authorize.mockReturnValue(false);
    const response = await POST(new NextRequest("https://app.test/api/internal/storage/maintenance", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(mocks.maintenance).not.toHaveBeenCalled();
  });

  it("dùng deadline nhỏ hơn giới hạn Vercel Function", async () => {
    mocks.authorize.mockReturnValue(true);
    const response = await POST(new NextRequest("https://app.test/api/internal/storage/maintenance", {
      method: "POST",
      headers: { authorization: "Bearer secret" },
    }));
    expect(response.status).toBe(200);
    expect(mocks.maintenance).toHaveBeenCalledWith({ deadlineMs: 47_000 });
  });

  it("không chạy worker khi rate limiter từ chối", async () => {
    mocks.authorize.mockReturnValue(true);
    mocks.rateLimit.mockResolvedValue(new Response(null, { status: 429 }));
    const response = await POST(new NextRequest("https://app.test/api/internal/storage/maintenance", { method: "POST" }));
    expect(response.status).toBe(429);
    expect(mocks.maintenance).not.toHaveBeenCalled();
  });
});
