import { afterEach, describe, expect, it } from "vitest";
import { createRealtimeCredentials } from "./crypto";

function decodePayload(jwt: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
}

describe("createRealtimeCredentials", () => {
  afterEach(() => {
    delete process.env.SUPABASE_JWT_SECRET;
    delete process.env.CHANNEL_SECRET;
  });

  it("ràng buộc token vào session và authorization version với TTL cân bằng 30 phút", () => {
    process.env.SUPABASE_JWT_SECRET = "realtime-test-secret";
    process.env.CHANNEL_SECRET = "channel-test-secret";
    const before = Math.floor(Date.now() / 1000);

    const credentials = createRealtimeCredentials(7, ["order:view"], 4, 9);

    expect(credentials).not.toBeNull();
    const payload = decodePayload(credentials!.accessToken);
    expect(payload).toMatchObject({
      sub: "7",
      session_version: 4,
      authorization_version: 9,
    });
    expect(Number(payload.exp) - before).toBeGreaterThanOrEqual(1_799);
    expect(Number(payload.exp) - before).toBeLessThanOrEqual(1_800);
  });
});
