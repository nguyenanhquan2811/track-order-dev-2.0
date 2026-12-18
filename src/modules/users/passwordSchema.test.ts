import { describe, expect, it } from "vitest";
import { BCRYPT_MAX_PASSWORD_BYTES, PASSWORD_MIN_LENGTH } from "./passwordPolicy";
import { passwordSchema } from "./passwordSchema";

describe("password policy", () => {
  it("từ chối mật khẩu ngắn hơn mức tối thiểu", () => {
    expect(passwordSchema.safeParse("a".repeat(PASSWORD_MIN_LENGTH - 1)).success).toBe(false);
  });

  it("chấp nhận passphrase đủ dài", () => {
    expect(passwordSchema.safeParse("mot-passphrase-dai").success).toBe(true);
  });

  it("từ chối giá trị vượt giới hạn byte thực tế của bcrypt", () => {
    const multibytePassword = "ẩ".repeat(Math.floor(BCRYPT_MAX_PASSWORD_BYTES / 3) + 1);
    expect(multibytePassword.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
    expect(passwordSchema.safeParse(multibytePassword).success).toBe(false);
  });
});
