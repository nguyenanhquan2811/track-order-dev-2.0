import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  rateLimit: vi.fn(),
  credentials: vi.fn(),
}));

vi.mock("@/infrastructure/distributedRateLimit", () => ({ consumeDistributedRateLimit: mocks.rateLimit }));
vi.mock("@/modules/payments/public", () => ({ getPublicPaymentRealtimeCredentials: mocks.credentials }));

import { GET } from "./route";

const token = "d".repeat(43);

describe("API token realtime thanh toán công khai", () => {
  beforeEach(() => {
    mocks.rateLimit.mockReset().mockResolvedValue({ allowed: true, resetAt: new Date(Date.now() + 60_000) });
    mocks.credentials.mockReset();
  });

  it("không cấp token nếu thiếu xác thực", async () => {
    const response = await GET(new NextRequest("http://localhost/api/public/payments/realtime-token"));
    expect(response.status).toBe(400);
    expect(mocks.credentials).not.toHaveBeenCalled();
  });

  it("trả credential nhưng cấm cache", async () => {
    const credentials = { accessToken: "jwt", accessTokenExpiresAt: 123, topicToken: "topic" };
    mocks.credentials.mockResolvedValue({
      success: true,
      message: "Tạo thông tin kết nối thanh toán trực tiếp thành công.",
      data: credentials,
    });
    const response = await GET(new NextRequest("http://localhost/api/public/payments/realtime-token", {
      headers: { Authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Tạo thông tin kết nối thanh toán trực tiếp thành công.",
      ...credentials,
    });
  });

  it("không đưa lỗi kỹ thuật vào response", async () => {
    mocks.credentials.mockRejectedValue(new Error("jwt secret value"));
    const response = await GET(new NextRequest("http://localhost/api/public/payments/realtime-token", {
      headers: { Authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Chưa thể kết nối cập nhật thanh toán trực tiếp.",
    });
  });
});
