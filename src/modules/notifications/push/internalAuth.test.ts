import { describe, expect, it } from "vitest";
import { isAuthorizedPushWorkerRequest } from "./internalAuth";

describe("push worker bearer authentication", () => {
  it("fail closed khi secret server thiếu", () => {
    expect(isAuthorizedPushWorkerRequest("Bearer secret", undefined)).toBe(false);
  });

  it("chỉ chấp nhận Bearer secret khớp hoàn toàn", () => {
    expect(isAuthorizedPushWorkerRequest("Bearer correct-secret", "correct-secret")).toBe(true);
    expect(isAuthorizedPushWorkerRequest("Bearer wrong-secret", "correct-secret")).toBe(false);
    expect(isAuthorizedPushWorkerRequest("Basic correct-secret", "correct-secret")).toBe(false);
    expect(isAuthorizedPushWorkerRequest(null, "correct-secret")).toBe(false);
  });
});
