import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/supabaseServer", () => ({
  supabaseAdmin: { channel: vi.fn(), removeChannel: vi.fn() },
}));

import {
  computePublicPaymentTopicToken,
  createPublicPaymentRealtimeCredentials,
} from "./publicRealtime";

describe("thông tin xác thực realtime công khai", () => {
  beforeEach(() => {
    process.env.CHANNEL_SECRET = "kenh-thanh-toan-thu-nghiem";
    process.env.SUPABASE_JWT_SECRET = "jwt-thanh-toan-thu-nghiem";
    process.env.PAYMENT_FEATURE_ENABLED = "true";
    process.env.PAYMENT_PUBLIC_REALTIME_ENABLED = "true";
  });

  afterEach(() => {
    delete process.env.CHANNEL_SECRET;
    delete process.env.SUPABASE_JWT_SECRET;
    delete process.env.PAYMENT_FEATURE_ENABLED;
    delete process.env.PAYMENT_PUBLIC_REALTIME_ENABLED;
  });

  it("tạo topic khó đoán và khác nhau cho từng payment", () => {
    const first = computePublicPaymentTopicToken("11111111-1111-1111-1111-111111111111");
    const second = computePublicPaymentTopicToken("22222222-2222-2222-2222-222222222222");
    expect(first).toMatch(/^[a-f0-9]{32}$/);
    expect(first).not.toBe(second);
  });

  it("JWT chỉ chứa claim tối thiểu cho topic payment công khai", () => {
    const credentials = createPublicPaymentRealtimeCredentials("11111111-1111-1111-1111-111111111111");
    expect(credentials).not.toBeNull();
    const payload = JSON.parse(Buffer.from(credentials!.accessToken.split(".")[1], "base64url").toString("utf8"));
    expect(payload).toMatchObject({
      role: "authenticated",
      realtime_kind: "public_payment",
      payment_topic: credentials!.topicToken,
    });
    expect(payload).not.toHaveProperty("permissions");
    expect(payload).not.toHaveProperty("providerTransactionId");
    expect(payload.exp - payload.iat).toBe(5 * 60);
  });

  it("không cấp JWT khi feature hoặc realtime đang tắt", () => {
    process.env.PAYMENT_PUBLIC_REALTIME_ENABLED = "false";
    expect(createPublicPaymentRealtimeCredentials("11111111-1111-1111-1111-111111111111")).toBeNull();
  });
});

