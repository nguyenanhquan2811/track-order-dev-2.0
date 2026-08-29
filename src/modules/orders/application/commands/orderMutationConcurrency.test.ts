import { describe, expect, it } from "vitest";
import { resolveOrderMutationVersion } from "./orderMutationConcurrency";

describe("resolveOrderMutationVersion", () => {
  it("giữ optimistic concurrency khi version chưa đổi", () => {
    expect(resolveOrderMutationVersion({
      currentVersion: 4,
      requestedVersion: 4,
      semanticSnapshotMatches: false,
    })).toEqual({ success: true, message: "Phiên bản đơn hàng hợp lệ.", data: 4 });
  });

  it("cho phép rebase khi chỉ nghiệp vụ khác thay đổi", () => {
    expect(resolveOrderMutationVersion({
      currentVersion: 6,
      requestedVersion: 4,
      semanticSnapshotMatches: true,
    })).toEqual({ success: true, message: "Phiên bản đơn hàng hợp lệ.", data: 6 });
  });

  it("từ chối khi version và snapshot nghiệp vụ đều đã đổi", () => {
    expect(resolveOrderMutationVersion({
      currentVersion: 6,
      requestedVersion: 4,
      semanticSnapshotMatches: false,
    })).toMatchObject({
      success: false,
      error: { code: "VERSION_CONFLICT" },
    });
  });
});
