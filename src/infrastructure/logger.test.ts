import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "./logger";

describe("structured logger redaction", () => {
  afterEach(() => vi.restoreAllMocks());

  it("ẩn credential ở cả context trực tiếp và lồng nhau", () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => undefined);
    logger.info("security event", {
      actorId: 7,
      authorization: "Bearer secret",
      nested: { accessToken: "token-value", safe: "visible" },
    });

    const entry = JSON.parse(String(output.mock.calls[0]?.[0]));
    expect(entry.authorization).toBe("[REDACTED]");
    expect(entry.nested.accessToken).toBe("[REDACTED]");
    expect(entry.nested.safe).toBe("visible");
  });
});
