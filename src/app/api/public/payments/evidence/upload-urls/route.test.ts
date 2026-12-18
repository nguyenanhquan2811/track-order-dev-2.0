import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  rateLimit: vi.fn(),
  issue: vi.fn(),
}));

vi.mock("@/infrastructure/distributedRateLimit", () => ({ consumeDistributedRateLimit: mocks.rateLimit }));
vi.mock("@/modules/payments/public", () => ({
  issuePublicEvidenceUploadUrls: mocks.issue,
  PublicPaymentEvidenceError: class PublicPaymentEvidenceError extends Error {
    constructor(public readonly status: number, message: string) {
      super(message);
      this.name = "PublicPaymentEvidenceError";
    }
  },
}));

import { POST } from "./route";

const token = "c".repeat(43);

describe("API chuẩn bị tải ảnh thanh toán", () => {
  beforeEach(() => {
    mocks.rateLimit.mockReset().mockResolvedValue({ allowed: true, resetAt: new Date(Date.now() + 60_000) });
    mocks.issue.mockReset();
  });

  it("không xử lý khi thiếu token", async () => {
    const response = await POST(new NextRequest("http://localhost/api/public/payments/evidence/upload-urls", {
      method: "POST",
    }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Thiếu thông tin xác thực của link theo dõi.",
    });
    expect(mocks.issue).not.toHaveBeenCalled();
  });

  it("giới hạn số lần yêu cầu và trả lỗi tiếng Việt", async () => {
    mocks.rateLimit.mockResolvedValue({ allowed: false, resetAt: new Date(Date.now() + 60_000) });
    const response = await POST(new NextRequest("http://localhost/api/public/payments/evidence/upload-urls", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }));
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Bạn đã yêu cầu tải ảnh quá nhiều lần. Vui lòng chờ rồi thử lại.",
    });
  });

  it("ẩn lỗi hạ tầng", async () => {
    mocks.issue.mockRejectedValue(new Error("storage credentials leaked"));
    const response = await POST(new NextRequest("http://localhost/api/public/payments/evidence/upload-urls", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ files: [{ mimeType: "image/jpeg", sizeBytes: 10 }] }),
    }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Chưa thể chuẩn bị tải ảnh. Vui lòng thử lại sau.",
    });
  });
});
