import { describe, expect, it } from "vitest";
import { isAuthorizedStorageMaintenanceRequest } from "./internalAuth";

describe("storage maintenance bearer authentication", () => {
  it("fail closed khi thiếu secret", () => {
    expect(isAuthorizedStorageMaintenanceRequest("Bearer secret", undefined)).toBe(false);
  });

  it("chỉ chấp nhận Bearer secret trùng hoàn toàn", () => {
    expect(isAuthorizedStorageMaintenanceRequest("Bearer correct", "correct")).toBe(true);
    expect(isAuthorizedStorageMaintenanceRequest("Bearer wrong", "correct")).toBe(false);
    expect(isAuthorizedStorageMaintenanceRequest("Basic correct", "correct")).toBe(false);
    expect(isAuthorizedStorageMaintenanceRequest(null, "correct")).toBe(false);
  });
});
