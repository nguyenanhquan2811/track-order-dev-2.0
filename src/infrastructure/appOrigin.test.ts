import { afterEach, describe, expect, it, vi } from "vitest";
import { getConfiguredApplicationOrigin, isTrustedRequestHost } from "./appOrigin";

const originalEnvironment = {
  APP_URL: process.env.APP_URL,
  AUTH_URL: process.env.AUTH_URL,
  NEXTAUTH_URL: process.env.NEXTAUTH_URL,
};

function restore(name: keyof typeof originalEnvironment) {
  const value = originalEnvironment[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe("canonical application origin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    restore("APP_URL");
    restore("AUTH_URL");
    restore("NEXTAUTH_URL");
  });

  it("fail closed khi production thiếu canonical origin", () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.APP_URL;
    delete process.env.AUTH_URL;
    delete process.env.NEXTAUTH_URL;
    expect(() => getConfiguredApplicationOrigin()).toThrow();
  });

  it("chỉ chấp nhận host và protocol đã cấu hình", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.APP_URL = "https://orders.example.test/path";
    const validHeaders = new Headers({
      host: "orders.example.test",
      "x-forwarded-proto": "https",
    });
    const invalidHeaders = new Headers({
      host: "evil.example.test",
      "x-forwarded-proto": "https",
    });

    expect(getConfiguredApplicationOrigin()).toBe("https://orders.example.test");
    expect(isTrustedRequestHost(validHeaders)).toBe(true);
    expect(isTrustedRequestHost(invalidHeaders)).toBe(false);
  });
});
