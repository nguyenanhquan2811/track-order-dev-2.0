import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  findRun: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireBusinessActionV1: mocks.authorize }));
vi.mock("@/infrastructure/db", () => ({ prisma: { storageCleanupRun: { findUnique: mocks.findRun } } }));
vi.mock("./metrics", () => ({ measureStorageMetrics: vi.fn() }));

import { getStorageCleanupRun } from "./dashboard";

describe("getStorageCleanupRun", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("giữ nguyên DTO lịch sử cleanup mà không đọc danh sách object cần xóa", async () => {
    const runId = "3c90182a-586a-4a5e-8d4e-33c78d17e1d1";
    const item = {
      id: "item-1",
      runId,
      orderIdSnapshot: 7,
      orderCodeSnapshot: "DH007",
      orderStatusSnapshot: "DELIVERING",
      orderCreatedAt: new Date("2026-01-01T00:00:00Z"),
      status: "WAITING_STORAGE",
      databaseDeletedAt: new Date("2026-09-02T05:00:00Z"),
      storageCompletedAt: null,
      photoCount: 2,
      fileCount: 4,
      estimatedBytes: BigInt(700),
      confirmedFreedBytes: BigInt(350),
      attemptCount: 1,
      lastError: "STORAGE_REMOVE_FAILED",
      storageTargets: [{ bucket: "photos", path: "7/private-photo.jpg", sizeBytes: 350 }],
      lockedAt: null,
      lockedBy: null,
    };
    mocks.findRun.mockImplementation(async ({ include }) => {
      // Model Prisma projection so a missing DTO field fails serialization.
      const selectedItem = Object.fromEntries(Object.entries(item).filter(([field]) => include.items.select[field]));
      return {
        id: runId,
        runDate: new Date("2026-09-02T00:00:00Z"),
        trigger: "STORAGE",
        status: "WAITING_STORAGE",
        requestedCount: 1,
        deletedCount: 1,
        skippedCount: 0,
        failedCount: 0,
        photoCount: 2,
        fileCount: 4,
        estimatedBytes: BigInt(700),
        confirmedFreedBytes: BigInt(350),
        startedAt: new Date("2026-09-02T05:00:00Z"),
        finishedAt: null,
        lastError: "STORAGE_REMOVE_FAILED",
        databaseBytesBefore: BigInt(400_000_000),
        storageBytesBefore: BigInt(900_000_000),
        databaseBytesAfter: null,
        storageBytesAfter: null,
        items: [selectedItem],
        _count: { items: 0 },
      };
    });

    await expect(getStorageCleanupRun(runId)).resolves.toEqual({
      id: runId,
      runDate: "2026-09-02",
      trigger: "STORAGE",
      status: "WAITING_STORAGE",
      requestedCount: 1,
      deletedCount: 1,
      completedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      photoCount: 2,
      fileCount: 4,
      estimatedBytes: "700",
      confirmedFreedBytes: "350",
      startedAt: "2026-09-02T05:00:00.000Z",
      finishedAt: null,
      lastError: "STORAGE_REMOVE_FAILED",
      databaseBytesBefore: "400000000",
      storageBytesBefore: "900000000",
      databaseBytesAfter: null,
      storageBytesAfter: null,
      items: [{
        id: "item-1",
        orderId: 7,
        orderCode: "DH007",
        orderStatus: "DELIVERING",
        orderCreatedAt: "2026-01-01T00:00:00.000Z",
        status: "WAITING_STORAGE",
        databaseDeletedAt: "2026-09-02T05:00:00.000Z",
        storageCompletedAt: null,
        photoCount: 2,
        fileCount: 4,
        estimatedBytes: "700",
        confirmedFreedBytes: "350",
        attemptCount: 1,
        lastError: "STORAGE_REMOVE_FAILED",
      }],
    });
    expect(mocks.authorize).toHaveBeenCalledWith(BUSINESS_ACTIONS.STORAGE.CLEANUP_RUN_VIEW, undefined);
    const query = mocks.findRun.mock.calls[0][0];
    expect(query.where).toEqual({ id: runId });
    expect(query.include.items.orderBy).toEqual([{ orderCreatedAt: "asc" }, { orderIdSnapshot: "asc" }]);
    expect(query.include.items.select.storageTargets).toBeUndefined();
    expect(query.include.items.take).toBeUndefined();
    expect(query.include.items.skip).toBeUndefined();
  });
});
