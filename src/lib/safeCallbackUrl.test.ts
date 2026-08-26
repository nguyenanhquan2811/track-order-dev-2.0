import { describe, expect, it } from "vitest";
import { sanitizeCallbackUrl } from "./safeCallbackUrl";

describe("sanitizeCallbackUrl", () => {
  it("giữ đường dẫn nội bộ cùng query và fragment", () => {
    expect(sanitizeCallbackUrl("/orders?page=2#latest")).toBe("/orders?page=2#latest");
  });

  it.each([
    "https://evil.example/path",
    "//evil.example/path",
    "/\\evil.example/path",
    "javascript:alert(1)",
    "/orders\nSet-Cookie:test=1",
    "orders",
    null,
  ])("đưa callback không an toàn về trang chủ: %s", (value) => {
    expect(sanitizeCallbackUrl(value)).toBe("/");
  });
});
