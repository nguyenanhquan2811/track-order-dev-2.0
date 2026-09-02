import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  rateLimit: vi.fn(),
  snapshot: vi.fn(),
}));

vi.mock("@/infrastructure/distributedRateLimit", () => ({ consumeDistributedRateLimit: mocks.rateLimit }));
vi.mock("@/modules/payments/public", () => ({ getPublicPaymentSnapshot: mocks.snapshot }));

import { GET } from "./route";

const token = "a".repeat(43);

describe("API snapshot thanh toán công khai", () => {
  beforeEach(() => {
    mocks.rateLimit.mockReset();
    mocks.snapshot.mockReset();
    mocks.rateLimit.mockResolvedValue({ allowed: true, remaining: 19, resetAt: new Date(Date.now() + 60_000) });
  });

  it("từ chối request thiếu token bằng lỗi tiếng Việt", async () => {
    const response = await GET(new NextRequest("http://localhost/api/public/payments/snapshot"));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Thiếu thông tin xác thực của link theo dõi.",
    });
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });

  it("trả snapshot và không cache dữ liệu tài chính", async () => {
    mocks.snapshot.mockResolvedValue({
      success: true,
      message: "Tải thông tin thanh toán thành công.",
      data: { available: true, status: "NOT_CONFIRMED" },
    });
    const response = await GET(new NextRequest("http://localhost/api/public/payments/snapshot", {
      headers: { Authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Tải thông tin thanh toán thành công.",
      available: true,
      status: "NOT_CONFIRMED",
    });
  });

  it("không đưa lỗi kỹ thuật ra người dùng", async () => {
    mocks.snapshot.mockRejectedValue(new Error("database connection refused"));
    const response = await GET(new NextRequest("http://localhost/api/public/payments/snapshot", {
      headers: { Authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Chưa thể tải thông tin thanh toán. Vui lòng thử lại sau.",
    });
  });
});
