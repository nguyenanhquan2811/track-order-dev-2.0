import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  rateLimit: vi.fn(),
  finalize: vi.fn(),
}));

vi.mock("@/infrastructure/distributedRateLimit", () => ({ consumeDistributedRateLimit: mocks.rateLimit }));
vi.mock("@/modules/payments/public", () => ({
  finalizePublicPaymentEvidence: mocks.finalize,
}));

import { POST } from "./route";

const token = "b".repeat(43);

describe("API hoàn tất ảnh thanh toán", () => {
  beforeEach(() => {
    mocks.rateLimit.mockReset();
    mocks.finalize.mockReset();
    mocks.rateLimit.mockResolvedValue({ allowed: true, remaining: 7, resetAt: new Date(Date.now() + 60_000) });
  });

  it("trả kết quả idempotent từ application service", async () => {
    mocks.finalize.mockResolvedValue({
      success: true,
      message: "Ảnh thanh toán đã được ghi nhận trước đó.",
      data: { submissionId: "submission-1", unchanged: true },
    });
    const response = await POST(new NextRequest("http://localhost/api/public/payments/evidence/finalize", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ mutationId: crypto.randomUUID(), ticketIds: [crypto.randomUUID()] }),
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Ảnh thanh toán đã được ghi nhận trước đó.",
      submissionId: "submission-1",
      unchanged: true,
    });
  });

  it("ẩn lỗi hạ tầng và chỉ trả thông báo tiếng Việt", async () => {
    mocks.finalize.mockRejectedValue(new Error("storage timeout"));
    const response = await POST(new NextRequest("http://localhost/api/public/payments/evidence/finalize", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Chưa thể ghi nhận ảnh thanh toán. Vui lòng thử lại sau.",
    });
  });
});
