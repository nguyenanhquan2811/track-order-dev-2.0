import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  authorizeCredentials,
  CaptchaVerificationError,
  LoginRateLimitedError,
  type CredentialAuthDependencies,
} from "./credentialsAuth";

const resetAt = new Date("2026-08-25T05:00:00.000Z");
const allowed = { allowed: true, remaining: 5, resetAt };

function dependencies(): CredentialAuthDependencies {
  return {
    consumeRateLimit: vi.fn().mockResolvedValue(allowed),
    verifyTurnstile: vi.fn().mockResolvedValue(true),
    findUser: vi.fn().mockResolvedValue({
      id: 7,
      name: "Security User",
      phone_number: "0901234567",
      password: "stored-hash",
      isActive: true,
      roleId: 2,
      sessionVersion: 3,
      authorizationVersion: 6,
      role: {
        slug: "sales",
        rolePermissions: [{ permission: { code: "order:view" } }],
      },
    }),
    comparePassword: vi.fn().mockResolvedValue(true),
  };
}

const request = new Request("https://app.test/api/auth/callback/credentials", {
  method: "POST",
  headers: { "x-forwarded-for": "192.0.2.10" },
});

describe("credentials authorization security boundary", () => {
  beforeEach(() => vi.clearAllMocks());

  it("áp dụng limiter và Turnstile ngay cả khi gọi callback endpoint trực tiếp", async () => {
    const deps = dependencies();
    const result = await authorizeCredentials({
      phone: "0901234567",
      password: "a-secure-passphrase",
      turnstileResponse: "captcha-token",
    }, request, deps);

    expect(deps.verifyTurnstile).toHaveBeenCalledWith("captcha-token", "192.0.2.10");
    expect(deps.consumeRateLimit).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ id: "7", sessionVersion: 3, authorizationVersion: 6 });
  });

  it("chặn trước khi gọi Turnstile khi precheck đã quá giới hạn", async () => {
    const deps = dependencies();
    vi.mocked(deps.consumeRateLimit).mockResolvedValueOnce({ ...allowed, allowed: false });

    await expect(authorizeCredentials({}, request, deps)).rejects.toBeInstanceOf(LoginRateLimitedError);
    expect(deps.verifyTurnstile).not.toHaveBeenCalled();
    expect(deps.findUser).not.toHaveBeenCalled();
  });

  it("từ chối callback không có Turnstile hợp lệ", async () => {
    const deps = dependencies();
    vi.mocked(deps.verifyTurnstile).mockResolvedValue(false);

    await expect(authorizeCredentials({
      phone: "0901234567",
      password: "a-secure-passphrase",
    }, request, deps)).rejects.toBeInstanceOf(CaptchaVerificationError);
    expect(deps.findUser).not.toHaveBeenCalled();
  });

  it("thực hiện dummy bcrypt comparison khi tài khoản không tồn tại", async () => {
    const deps = dependencies();
    vi.mocked(deps.findUser).mockResolvedValue(null);

    await expect(authorizeCredentials({
      phone: "0999999999",
      password: "a-secure-passphrase",
      turnstileResponse: "captcha-token",
    }, request, deps)).resolves.toBeNull();
    expect(deps.comparePassword).toHaveBeenCalledOnce();
  });
});
