import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  authorized: vi.fn(),
  rateLimit: vi.fn(),
  process: vi.fn(),
  provision: vi.fn(),
  reconcile: vi.fn(),
  retention: vi.fn(),
  health: vi.fn(),
}));

vi.mock("@/infrastructure/httpRateLimit", () => ({ distributedRateLimitResponse: mocks.rateLimit }));
vi.mock("@/modules/payments/workers", () => ({
  isAuthorizedPaymentWorkerRequest: mocks.authorized,
  processPaymentInboxBatch: mocks.process,
  processPaymentProviderRequestBatch: mocks.provision,
  runPaymentReconciliation: mocks.reconcile,
  runPaymentRetention: mocks.retention,
  getPaymentHealthSnapshot: mocks.health,
}));

import { GET as health } from "./health/route";
import { POST as process } from "./process/route";
import { POST as provision } from "./provision/route";
import { POST as reconcile } from "./reconcile/route";
import { POST as retention } from "./retention/route";

describe("API worker thanh toán nội bộ", () => {
  beforeEach(() => {
    mocks.authorized.mockReset().mockReturnValue(false);
    mocks.rateLimit.mockReset().mockResolvedValue(null);
    mocks.process.mockReset();
    mocks.provision.mockReset();
    mocks.reconcile.mockReset();
    mocks.retention.mockReset();
    mocks.health.mockReset();
  });

  it.each([
    ["health", health],
    ["process", process],
    ["provision", provision],
    ["reconcile", reconcile],
    ["retention", retention],
  ])("từ chối route %s trước khi chạy worker", async (_name, handler) => {
    const response = await handler(new NextRequest("http://localhost/api/internal/payments/test"));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ success: false, error: "Yêu cầu không được phép." });
  });

  it("health trả 503 cùng chi tiết quan sát khi hệ thống không khỏe", async () => {
    mocks.authorized.mockReturnValue(true);
    mocks.health.mockResolvedValue({ healthy: false, issues: ["Hàng đợi đang chậm."] });
    const response = await health(new NextRequest("http://localhost/api/internal/payments/health", {
      headers: { Authorization: "Bearer secret" },
    }));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Thao tác thành công.",
      healthy: false,
      issues: ["Hàng đợi đang chậm."],
    });
  });

  it.each([
    ["process", process, mocks.process, "Không thể xử lý hàng đợi giao dịch thanh toán."],
    ["provision", provision, mocks.provision, "Không thể chuẩn bị yêu cầu thanh toán payOS."],
    ["reconcile", reconcile, mocks.reconcile, "Không thể đồng bộ giao dịch từ nhà cung cấp thanh toán."],
    ["retention", retention, mocks.retention, "Không thể dọn dữ liệu thanh toán đã hết thời gian lưu trữ."],
  ])("ẩn lỗi kỹ thuật của route %s", async (_name, handler, worker, message) => {
    mocks.authorized.mockReturnValue(true);
    worker.mockRejectedValue(new Error("database password"));
    const response = await handler(new NextRequest("http://localhost/api/internal/payments/test", {
      method: "POST",
      headers: { Authorization: "Bearer secret" },
    }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ success: false, error: message });
  });
});
