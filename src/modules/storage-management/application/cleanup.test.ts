vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
import { OrderStatus, StorageCleanupTrigger } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageMetrics } from "./metrics";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  itemFindUnique: vi.fn(),
  itemUpdate: vi.fn(),
  itemFindMany: vi.fn(),
  runFindMany: vi.fn(),
  runUpdate: vi.fn(),
  stateUpsert: vi.fn(),
  storageRemove: vi.fn(),
  measure: vi.fn(),
  persist: vi.fn(),
}));
vi.mock("@/infrastructure/db", () => ({ prisma: {
  $transaction: mocks.transaction,
  storageCleanupItem: {
    findUnique: mocks.itemFindUnique,
    findMany: mocks.itemFindMany,
    update: mocks.itemUpdate,
  },
  storageCleanupRun: { findMany: mocks.runFindMany, update: mocks.runUpdate },
  storageManagementState: { upsert: mocks.stateUpsert },
} }));
vi.mock("@/infrastructure/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabaseServer", () => ({
  supabaseAdmin: { storage: { from: vi.fn(() => ({ remove: mocks.storageRemove })) } },
}));
vi.mock("./metrics", () => ({
  measureStorageMetrics: mocks.measure,
  persistStorageState: mocks.persist,
}));

import {
  createDailyCleanupRun,
  drainItemStorage,
  purgeOrderDatabase,
  runStorageMaintenance,
} from "./cleanup";

function metrics(databaseBytes: bigint, storageBytes: bigint): StorageMetrics {
  return {
    databaseBytes,
    storageBytes,
    orderCount: 0,
    ordersByStatus: Object.fromEntries(Object.values(OrderStatus).map((status) => [status, 0])) as StorageMetrics["ordersByStatus"],
    photoCount: 0,
    photoBytes: BigInt(0),
    eligibleOrderCount: 0,
  };
}

describe("createDailyCleanupRun", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STORAGE_AUTO_CLEANUP_ENABLED = "true";
    mocks.runFindMany.mockResolvedValue([]);
    mocks.itemFindMany.mockResolvedValue([]);
    mocks.persist.mockResolvedValue(undefined);
  });

  afterEach(() => {
    delete process.env.STORAGE_AUTO_CLEANUP_ENABLED;
  });

  it("không tạo run khi cả hai quota còn dưới 90%", async () => {
    await expect(createDailyCleanupRun(metrics(BigInt(449_999_999), BigInt(899_999_999)))).resolves.toBeNull();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("tạo đúng snapshot tối đa 200 Order cũ nhất khi Database chạm 90%", async () => {
    const candidate = { id: 4, orderCode: "DH004", orderStatus: OrderStatus.DELIVERING, createdAt: new Date("2026-01-01Z") };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      storageCleanupRun: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }) => ({ id: "run-1", ...data })),
      },
      storageCleanupItem: { findMany: vi.fn().mockResolvedValue([]) },
      order: { findMany: vi.fn().mockResolvedValue([candidate]) },
    };
    mocks.transaction.mockImplementation(async (callback) => callback(tx));

    const result = await createDailyCleanupRun(
      metrics(BigInt(450_000_000), BigInt(10)),
      new Date("2026-09-02T05:00:00Z"),
    );

    expect(result?.trigger).toBe(StorageCleanupTrigger.DATABASE);
    expect(tx.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 200,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }));
    expect(tx.storageCleanupRun.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      requestedCount: 1,
      items: { create: [expect.objectContaining({ orderIdSnapshot: 4 })] },
    }) });
  });

  it("không tạo run thứ hai nếu ngày HCM đã tồn tại", async () => {
    const existing = { id: "existing-run" };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      storageCleanupRun: { findUnique: vi.fn().mockResolvedValue(existing) },
    };
    mocks.transaction.mockImplementation(async (callback) => callback(tx));
    await expect(createDailyCleanupRun(
      metrics(BigInt(1), BigInt(900_000_000)),
      new Date("2026-09-02T05:00:00Z"),
    )).resolves.toEqual(existing);
  });

  it("xóa graph payment bất kể trạng thái và detach audit trước khi hard-delete Order", async () => {
    const fn = () => vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      storageCleanupItem: {
        findUnique: vi.fn().mockResolvedValue({
          id: "item-1",
          runId: "run-1",
          orderIdSnapshot: 7,
          databaseDeletedAt: null,
        }),
        update: fn(),
      },
      storageCleanupRun: { update: fn() },
      order: {
        findUnique: vi.fn().mockResolvedValue({
          id: 7,
          orderCode: "DH007",
          orderStatus: OrderStatus.DELIVERING,
          createdAt: new Date("2026-01-01Z"),
        }),
        delete: fn(),
      },
      paymentIntent: { findMany: vi.fn().mockResolvedValue([{ id: 70 }]), deleteMany: fn() },
      deliveryPhoto: { findMany: vi.fn().mockResolvedValue([{ filePath: "7/photo.jpg", fileSize: 120 }]) },
      paymentEvidenceFile: {
        findMany: vi.fn().mockResolvedValue([{ storageBucket: "payment-evidence", storageKey: "7/evidence.jpg", sizeBytes: 80 }]),
        deleteMany: fn(),
      },
      paymentEvidenceUploadTicket: {
        findMany: vi.fn().mockResolvedValue([{ storageBucket: "payment-evidence", storageKey: "7/pending.jpg", expectedSizeBytes: 40 }]),
        deleteMany: fn(),
      },
      orderStatusLog: { findMany: vi.fn().mockResolvedValue([]) },
      notificationEvent: { findMany: vi.fn().mockResolvedValue([]), deleteMany: fn() },
      userNotification: { deleteMany: fn() },
      paymentEvidenceSubmission: { deleteMany: fn() },
      paymentAllocation: { deleteMany: fn() },
      paymentReviewCase: { deleteMany: fn() },
      paymentProviderRequest: { deleteMany: fn() },
      paymentAuditEvent: { updateMany: fn() },
    };
    mocks.transaction.mockImplementation(async (callback) => callback(tx));

    await purgeOrderDatabase("item-1", new Date("2026-09-02T05:00:00Z"));

    expect(tx.paymentAllocation.deleteMany).toHaveBeenCalled();
    expect(tx.paymentReviewCase.deleteMany).toHaveBeenCalled();
    expect(tx.paymentProviderRequest.deleteMany).toHaveBeenCalled();
    expect(tx.paymentAuditEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { orderId: null, paymentIntentId: null },
    }));
    expect(tx.paymentIntent.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [70] } } });
    expect(tx.order.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(tx.storageCleanupItem.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: "WAITING_STORAGE",
        photoCount: 1,
        fileCount: 3,
        estimatedBytes: BigInt(240),
      }),
    }));
  });

  it("coi object đã mất là thành công idempotent và không cộng freed bytes", async () => {
    const item = {
      id: "item-1",
      databaseDeletedAt: new Date(),
      attemptCount: 0,
      storageTargets: [{ bucket: "photos", path: "missing.jpg", sizeBytes: 500 }],
    };
    mocks.itemFindUnique.mockResolvedValue(item);
    mocks.itemUpdate.mockImplementation(async ({ data }) => ({ ...item, ...data }));
    mocks.storageRemove.mockResolvedValue({ data: [], error: null });

    await drainItemStorage("item-1", new Date("2026-09-02T05:00:00Z"));

    expect(mocks.storageRemove).toHaveBeenCalledWith(["missing.jpg"]);
    expect(mocks.itemUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ confirmedFreedBytes: { increment: BigInt(0) } }),
    }));
    expect(mocks.itemUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "COMPLETED" }),
    }));
  });

  it("flag false vẫn cập nhật metrics nhưng không claim hay xử lý item đang dở", async () => {
    process.env.STORAGE_AUTO_CLEANUP_ENABLED = "false";
    const currentMetrics = metrics(BigInt(450_000_000), BigInt(900_000_000));
    mocks.measure.mockResolvedValue(currentMetrics);

    await expect(runStorageMaintenance({ deadlineMs: 1_000 })).resolves.toEqual({
      processed: 0,
      runId: null,
      databaseBytes: "450000000",
      storageBytes: "900000000",
      autoCleanupEnabled: false,
    });

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.persist).toHaveBeenCalledWith(currentMetrics, expect.objectContaining({ success: true }));
  });
});
