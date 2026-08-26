import { afterEach, describe, expect, it, vi } from "vitest";
import { getConfiguredApplicationOrigin, isTrustedRequestHost } from "./appOrigin";

const originalEnvironment = {
  APP_URL: process.env.APP_URL,
  AUTH_URL: process.env.AUTH_URL,
  NEXTAUTH_URL: process.env.NEXTAUTH_URL,
  VERCEL_ENV: process.env.VERCEL_ENV,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  VERCEL_URL: process.env.VERCEL_URL,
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
    restore("VERCEL_ENV");
    restore("VERCEL_PROJECT_PRODUCTION_URL");
    restore("VERCEL_URL");
  });

  it("fail closed khi production thiếu canonical origin", () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.APP_URL;
    delete process.env.AUTH_URL;
    delete process.env.NEXTAUTH_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    expect(() => getConfiguredApplicationOrigin()).toThrow();
  });

  it("dùng production URL do Vercel cung cấp khi không cấu hình thủ công", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "orders.example.test");
    delete process.env.APP_URL;
    delete process.env.AUTH_URL;
    delete process.env.NEXTAUTH_URL;

    expect(getConfiguredApplicationOrigin()).toBe("https://orders.example.test");
  });

  it("dùng deployment URL của Vercel trong preview", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", "orders-git-feature.example.test");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "orders.example.test");
    delete process.env.APP_URL;
    delete process.env.AUTH_URL;
    delete process.env.NEXTAUTH_URL;

    expect(getConfiguredApplicationOrigin()).toBe("https://orders-git-feature.example.test");
  });

  it("ưu tiên origin cấu hình thủ công hơn URL hệ thống của Vercel", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://custom.example.test/path");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "orders.example.test");

    expect(getConfiguredApplicationOrigin()).toBe("https://custom.example.test");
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
