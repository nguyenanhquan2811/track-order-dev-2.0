import { describe, expect, it } from "vitest";
import { createContentSecurityPolicy } from "./contentSecurityPolicy";

describe("enforced content security policy", () => {
  it("dùng nonce, strict-dynamic và không cho inline script", () => {
    const policy = createContentSecurityPolicy("test-nonce", true);
    expect(policy).toContain("'nonce-test-nonce'");
    expect(policy).toContain("'strict-dynamic'");
    expect(policy).toContain("script-src-attr 'none'");
    expect(policy).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).toContain("upgrade-insecure-requests");
  });

  it("chỉ cho phép eval phục vụ React/Turbopack trong development", () => {
    const policy = createContentSecurityPolicy("dev-nonce", false);
    expect(policy).toContain("script-src 'self' 'nonce-dev-nonce' 'strict-dynamic' 'unsafe-eval'");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });
});
