import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import webhookFixture from "./__fixtures__/webhook-v1.json";
import apiV2Fixture from "./__fixtures__/api-v2-list.json";
import { normalizeSepayApiV2, normalizeSepayWebhook } from "./normalize";
import { sepayApiV2ListSchema, sepayWebhookV1Schema } from "./schema";
import { verifySepayWebhookSignature } from "./signature";

describe("SePay provider contracts", () => {
  it("accepts webhook v1 numeric IDs without conflating them with API v2 UUIDs", () => {
    const webhook = normalizeSepayWebhook(sepayWebhookV1Schema.parse(webhookFixture));
    const apiResponse = sepayApiV2ListSchema.parse(apiV2Fixture);
    const apiTransaction = normalizeSepayApiV2(apiResponse.data[0]);
    expect(webhook.identifier).toEqual({ namespace: "SEPAY_WEBHOOK_ID", externalId: "92704" });
    expect(apiTransaction.identifier).toEqual({
      namespace: "SEPAY_API_V2_ID",
      externalId: "a1b2c3d4-e5f6-4890-abcd-ef1234567890",
    });
    expect(webhook.amount).toBe(apiTransaction.amount);
    expect(webhook.bankReference).toBe(apiTransaction.bankReference);
  });

  it("verifies the raw-body HMAC in constant-time compatible format", () => {
    const rawBody = JSON.stringify(webhookFixture);
    const secret = "test-sepay-secret";
    const timestamp = "1787882400";
    const signature = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
    expect(verifySepayWebhookSignature({
      rawBody,
      secret,
      timestamp,
      signature,
      now: new Date(Number(timestamp) * 1000),
    })).toMatchObject({ ok: true, timestamp: Number(timestamp) });
  });

  it("fails closed for stale timestamps and any body mutation", () => {
    const rawBody = JSON.stringify(webhookFixture);
    const secret = "test-sepay-secret";
    const timestamp = "1787882400";
    const signature = `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
    expect(verifySepayWebhookSignature({
      rawBody,
      secret,
      timestamp,
      signature,
      now: new Date((Number(timestamp) + 301) * 1000),
    })).toEqual({ ok: false, reason: "STALE_TIMESTAMP" });
    expect(verifySepayWebhookSignature({
      rawBody: `${rawBody} `,
      secret,
      timestamp,
      signature,
      now: new Date(Number(timestamp) * 1000),
    })).toEqual({ ok: false, reason: "SIGNATURE_MISMATCH" });
  });
});

