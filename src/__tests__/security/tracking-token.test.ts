import { describe, expect, it } from "vitest";
import { effectiveTrackingExpiry, expiryAfterDelivery } from "@/modules/tracking/domain/expiry";
import { createOpaqueTrackingToken, hashTrackingToken } from "@/modules/tracking/server/token";

describe("opaque tracking tokens", () => {
  it("returns high-entropy URL-safe tokens and stores only their hash", () => {
    const first = createOpaqueTrackingToken();
    const second = createOpaqueTrackingToken();
    expect(first.rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.tokenHash).toBe(hashTrackingToken(first.rawToken));
    expect(first.rawToken).not.toBe(second.rawToken);
    expect(first.tokenHash).not.toContain(first.rawToken);
  });
});

describe("tracking expiry", () => {
  it("is anchored to deliveredAt", () => {
    const deliveredAt = new Date("2026-08-01T10:00:00.000Z");
    expect(expiryAfterDelivery(deliveredAt)).toEqual(new Date("2026-08-08T10:00:00.000Z"));
  });

  it("uses the earliest of explicit token and delivery expiry", () => {
    const deliveredAt = new Date("2026-08-01T10:00:00.000Z");
    const earlierTokenExpiry = new Date("2026-08-03T10:00:00.000Z");
    expect(effectiveTrackingExpiry(earlierTokenExpiry, deliveredAt)).toEqual(earlierTokenExpiry);
  });

  it("leaves an undelivered token open until delivery or explicit expiry", () => {
    expect(effectiveTrackingExpiry(null, null)).toBeNull();
  });
});
