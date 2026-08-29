import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));
vi.mock("@/modules/authz/server/guards", () => ({
  AuthorizationError: class AuthorizationError extends Error {
    constructor(public readonly code: string) {
      super(code);
    }
  },
}));

import { OrderOperationError } from "../domain/types";
import { toOrderActionFailure } from "./orderActionError";

describe("toOrderActionFailure", () => {
  it("serializes an expected business error as plain data", () => {
    const result = toOrderActionFailure(
      new OrderOperationError("⚠ Thiếu thông tin điều phối.", "INVALID_STATUS_TRANSITION"),
    );

    expect(result).toEqual({
      code: "INVALID_STATUS_TRANSITION",
      message: "⚠ Thiếu thông tin điều phối.",
    });
    expect(result).not.toBeInstanceOf(Error);
  });

  it("serializes validation failures without exposing Zod internals", () => {
    const parsed = z.object({ orderId: z.number() }).safeParse({ orderId: "1" });
    if (parsed.success) throw new Error("Expected invalid fixture");

    expect(toOrderActionFailure(parsed.error)).toEqual({
      code: "INVALID_INPUT",
      message: "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.",
    });
  });

  it("sanitizes unexpected exceptions", () => {
    expect(toOrderActionFailure(new Error("database password leaked"))).toEqual({
      code: "ORDER_OPERATION_FAILED",
      message: "Không thể hoàn tất thao tác với đơn hàng. Vui lòng thử lại sau.",
    });
  });
});
