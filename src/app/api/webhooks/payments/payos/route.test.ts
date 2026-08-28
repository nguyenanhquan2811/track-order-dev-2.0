import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const payload = {
  code: "00",
  desc: "success",
  success: true,
  data: {
    orderCode: 42,
    amount: 500000,
    description: "BH12345",
    accountNumber: "1017588888",
    reference: "FT260828000001",
    transactionDateTime: "2026-08-28 18:00:00",
    currency: "VND",
    paymentLinkId: "124c33293c434a85be5b7f8761a27a07",
    code: "00",
    desc: "Thành công",
  },
  signature: "a".repeat(64),
};

const mocks = vi.hoisted(() => ({
  flags: vi.fn(),
  verify: vi.fn(),
  persist: vi.fn(),
  process: vi.fn(),
}));

vi.mock("@/modules/payments/config", () => ({
  readPaymentEnvironmentFlags: mocks.flags,
  readActivePaymentProvider: () => "PAYOS",
}));
vi.mock("@/modules/payments/providers/payos", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/modules/payments/providers/payos")>();
  return { ...original, getPayOsGateway: () => ({ verifyWebhook: mocks.verify }) };
});
vi.mock("@/modules/payments/webhooks", () => ({
  persistVerifiedProviderWebhook: mocks.persist,
  pickSafePayOsHeaders: () => ({}),
  processWebhookInboxItem: mocks.process,
}));

import { POST } from "./route";

describe("payOS webhook route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.flags.mockReturnValue({ featureEnabled: true, webhookIngestEnabled: true });
    mocks.verify.mockResolvedValue(payload.data);
    mocks.persist.mockResolvedValue({ id: BigInt(7) });
    mocks.process.mockResolvedValue(undefined);
  });

  it("verifies and durably persists before processing", async () => {
    const response = await POST(new NextRequest("https://app.test/api/webhooks/payments/payos", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "content-type": "application/json" },
    }));
    expect(response.status).toBe(200);
    expect(mocks.verify).toHaveBeenCalledOnce();
    expect(mocks.persist).toHaveBeenCalledWith(expect.objectContaining({ provider: "PAYOS" }));
    expect(mocks.persist.mock.invocationCallOrder[0]).toBeLessThan(mocks.process.mock.invocationCallOrder[0]);
  });

  it("does not persist a webhook whose signature cannot be verified", async () => {
    mocks.verify.mockRejectedValue(new Error("invalid"));
    const response = await POST(new NextRequest("https://app.test/api/webhooks/payments/payos", {
      method: "POST",
      body: JSON.stringify(payload),
    }));
    expect(response.status).toBe(401);
    expect(mocks.persist).not.toHaveBeenCalled();
  });
});
