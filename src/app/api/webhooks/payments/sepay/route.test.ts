import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "@/modules/payments/providers/sepay/__fixtures__/webhook-v1.json";

const mocks = vi.hoisted(() => ({
  flags: vi.fn(),
  persist: vi.fn(),
  process: vi.fn(),
}));

vi.mock("@/modules/payments/config", () => ({
  readPaymentEnvironmentFlags: mocks.flags,
  readActivePaymentProvider: () => "SEPAY",
}));
vi.mock("@/modules/payments/webhooks", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/modules/payments/webhooks")>();
  return {
    ...original,
    persistVerifiedSepayWebhook: mocks.persist,
    processWebhookInboxItem: mocks.process,
  };
});

import { POST } from "./route";

function signedRequest(rawBody: string, timestamp: string, secret: string) {
  const signature = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
  return new NextRequest("https://app.test/api/webhooks/payments/sepay", {
    method: "POST",
    body: rawBody,
    headers: {
      "content-type": "application/json",
      "x-sepay-signature": signature,
      "x-sepay-timestamp": timestamp,
    },
  });
}

describe("SePay webhook route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SEPAY_WEBHOOK_SECRET = "webhook-secret";
    mocks.flags.mockReturnValue({ featureEnabled: true, webhookIngestEnabled: true });
    mocks.persist.mockResolvedValue({ id: BigInt(42) });
    mocks.process.mockResolvedValue(undefined);
  });

  it("persists before returning the exact SePay acknowledgement", async () => {
    const rawBody = JSON.stringify(fixture);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(signedRequest(rawBody, timestamp, "webhook-secret"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.text()).toBe('{"success":true}');
    expect(mocks.persist).toHaveBeenCalledOnce();
    expect(mocks.process).toHaveBeenCalledWith(BigInt(42));
    expect(mocks.persist.mock.invocationCallOrder[0]).toBeLessThan(mocks.process.mock.invocationCallOrder[0]);
  });

  it("still acknowledges a durable delivery when immediate processing fails", async () => {
    mocks.process.mockRejectedValue(new Error("worker retry"));
    const rawBody = JSON.stringify(fixture);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(signedRequest(rawBody, timestamp, "webhook-secret"));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"success":true}');
  });

  it("does not persist invalid signatures or stale timestamps", async () => {
    const rawBody = JSON.stringify(fixture);
    const now = Math.floor(Date.now() / 1000);
    const invalid = await POST(signedRequest(rawBody, String(now), "wrong-secret"));
    const stale = await POST(signedRequest(rawBody, String(now - 301), "webhook-secret"));

    expect(invalid.status).toBe(401);
    expect(stale.status).toBe(401);
    expect(mocks.persist).not.toHaveBeenCalled();
  });

  it("fails closed when webhook ingestion is disabled", async () => {
    mocks.flags.mockReturnValue({ featureEnabled: true, webhookIngestEnabled: false });
    const response = await POST(new NextRequest("https://app.test/api/webhooks/payments/sepay", {
      method: "POST",
      body: JSON.stringify(fixture),
    }));
    expect(response.status).toBe(503);
    expect(mocks.persist).not.toHaveBeenCalled();
  });
});
