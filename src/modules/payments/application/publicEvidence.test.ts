import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveGrant: vi.fn(),
  findSubmission: vi.fn(),
  findIntent: vi.fn(),
  findSettings: vi.fn(),
  createTickets: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/modules/tracking/application/resolvePublicTrackingGrant", () => ({
  resolvePublicTrackingGrant: mocks.resolveGrant,
}));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    paymentEvidenceSubmission: { findUnique: mocks.findSubmission },
    paymentIntent: { findFirst: mocks.findIntent },
    paymentSettings: { findUnique: mocks.findSettings },
    paymentEvidenceUploadTicket: { createMany: mocks.createTickets },
  },
}));
vi.mock("@/lib/supabaseServer", () => ({ supabaseAdmin: { storage: { from: vi.fn() } } }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: vi.fn() }));
vi.mock("@/modules/orders/application/commands/mutationSupport", () => ({ publishCommittedOrderMutation: vi.fn() }));
vi.mock("../publicRealtime", () => ({ publishCommittedPublicPaymentSignal: vi.fn() }));

import { finalizePublicPaymentEvidence, issuePublicEvidenceUploadUrls } from "./publicEvidence";

const mutationId = "550e8400-e29b-41d4-a716-446655440000";

describe("idempotency ảnh thanh toán công khai", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveGrant.mockResolvedValue({
      success: true,
      message: "Link theo dõi hợp lệ.",
      data: { tokenId: 7, orderId: 11, scopes: [] },
    });
    process.env.PAYMENT_FEATURE_ENABLED = "true";
    process.env.PAYMENT_EVIDENCE_ENABLED = "true";
  });

  afterEach(() => {
    delete process.env.PAYMENT_FEATURE_ENABLED;
    delete process.env.PAYMENT_EVIDENCE_ENABLED;
  });

  it("trả lại đúng submission khi cùng token gửi lại mutation", async () => {
    mocks.findSubmission.mockResolvedValue({
      publicId: "submission-public-id",
      paymentIntent: { orderId: 11 },
      trackingTokenId: 7,
    });

    await expect(finalizePublicPaymentEvidence("a".repeat(43), {
      mutationId,
      ticketIds: ["550e8400-e29b-41d4-a716-446655440001"],
    })).resolves.toEqual({
      success: true,
      message: "Ảnh thanh toán đã được ghi nhận trước đó.",
      data: {
        submissionId: "submission-public-id",
        unchanged: true,
      },
    });
  });

  it("không cho dùng lại mutation của token hoặc đơn khác", async () => {
    mocks.findSubmission.mockResolvedValue({
      publicId: "submission-public-id",
      paymentIntent: { orderId: 99 },
      trackingTokenId: 8,
    });

    await expect(finalizePublicPaymentEvidence("a".repeat(43), {
      mutationId,
      ticketIds: ["550e8400-e29b-41d4-a716-446655440001"],
    })).resolves.toEqual({
      success: false,
      error: {
        status: 409,
        message: "Mã gửi ảnh đã được sử dụng cho một yêu cầu thanh toán khác.",
      },
    });
  });

  it("cưỡng chế thời gian chờ gửi ảnh ở máy chủ", async () => {
    mocks.findIntent.mockResolvedValue({
      id: 20,
      publicId: "payment-public-id",
      status: "ACTIVE",
      provider: "PAYOS",
      createdAt: new Date(),
      providerRequest: { status: "READY", readyAt: new Date() },
      order: { orderStatus: "PREPARING", paymentStatus: "NOT_CONFIRMED" },
      evidenceSubmissions: [],
    });
    mocks.findSettings.mockResolvedValue({ evidenceEnabled: true, evidenceDelayMinutes: 15 });

    await expect(issuePublicEvidenceUploadUrls("a".repeat(43), {
      files: [{ mimeType: "image/jpeg", sizeBytes: 100 }],
    })).resolves.toMatchObject({
      success: false,
      error: {
        status: 409,
        message: expect.stringContaining("Hệ thống vẫn đang chờ ngân hàng cập nhật"),
      },
    });
    expect(mocks.createTickets).not.toHaveBeenCalled();
  });

  it("không mở upload khi payOS chưa chuẩn bị xong QR", async () => {
    mocks.findIntent.mockResolvedValue({
      id: 20,
      publicId: "payment-public-id",
      status: "ACTIVE",
      provider: "PAYOS",
      createdAt: new Date(Date.now() - 60 * 60_000),
      providerRequest: { status: "PENDING", readyAt: null },
      order: { orderStatus: "PREPARING", paymentStatus: "NOT_CONFIRMED" },
      evidenceSubmissions: [],
    });
    mocks.findSettings.mockResolvedValue({ evidenceEnabled: true, evidenceDelayMinutes: 15 });

    await expect(issuePublicEvidenceUploadUrls("a".repeat(43), {
      files: [{ mimeType: "image/jpeg", sizeBytes: 100 }],
    })).resolves.toEqual({
      success: false,
      error: {
        status: 409,
        message: "Mã QR thanh toán vẫn đang được chuẩn bị.",
      },
    });
    expect(mocks.createTickets).not.toHaveBeenCalled();
  });
});
