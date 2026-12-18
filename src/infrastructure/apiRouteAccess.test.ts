import { describe, expect, it } from "vitest";
import { classifyApiRoute } from "./apiRouteAccess";

describe("classifyApiRoute", () => {
  it.each([
    ["/api/auth/session", "auth"],
    ["/api/public/orders/token", "public"],
    ["/api/internal/push/drain", "internal"],
    ["/api/webhooks/payments/payos", "provider-webhook"],
    ["/api/webhooks/payments/sepay", "provider-webhook"],
    ["/api/orders", "protected"],
    ["/api/notifications", "protected"],
    ["/api/push/subscriptions", "protected"],
    ["/api/realtime/token", "protected"],
    ["/orders", "not-api"],
  ] as const)("phân loại %s là %s", (pathname, expected) => {
    expect(classifyApiRoute(pathname)).toBe(expected);
  });

  it("không để prefix gần giống vượt qua boundary", () => {
    expect(classifyApiRoute("/api/publicity/orders")).toBe("protected");
    expect(classifyApiRoute("/api/internal-tools")).toBe("protected");
    expect(classifyApiRoute("/api/authentication")).toBe("protected");
    expect(classifyApiRoute("/api/webhooks/payments/payos/extra")).toBe("protected");
    expect(classifyApiRoute("/api/webhooks/payments/sepay/extra")).toBe("protected");
    expect(classifyApiRoute("/api/webhooks/payments/unknown")).toBe("protected");
    expect(classifyApiRoute("/api/webhooks-payment/payos")).toBe("protected");
  });
});
