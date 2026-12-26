vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
import { OrderStatus, StorageCleanupTrigger, StorageCleanupItemStatus, type StorageCleanupItem } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageMetrics } from "./metrics";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  databaseQuery: vi.fn(),
  itemFindUnique: vi.fn(),
  itemUpdate: vi.fn(),
  itemFindMany: vi.fn(),
  runFindMany: vi.fn(),
  runUpdate: vi.fn(),
  stateUpsert: vi.fn(),
  storageRemove: vi.fn(),
  storageInfo: vi.fn(),
  measure: vi.fn(),
  persist: vi.fn(),
}));
vi.mock("@/infrastructure/db", () => ({ prisma: {
  $transaction: mocks.transaction,
  $queryRaw: mocks.databaseQuery,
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
  createSupabaseAdminWithSignal: () => ({ storage: { from: vi.fn(() => ({ remove: mocks.storageRemove, info: mocks.storageInfo })) } }),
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
  processClaimedItem,
  finalizeCleanupRuns,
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
    mocks.databaseQuery.mockResolvedValue([{ remains: false }]);
    mocks.storageInfo.mockResolvedValue({ data: null, error: { statusCode: "404", message: "Not found" } });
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
    expect(tx.order.delete).toHaveBeenCalledWith({ where: { id: 7 }, select: { id: true } });
    expect(tx.storageCleanupItem.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: "PROCESSING",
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
    mocks.storageInfo.mockResolvedValue({ data: null, error: { statusCode: "404", message: "Object not found" } });

    await drainItemStorage("item-1", new Date("2026-09-02T05:00:00Z"));

    expect(mocks.storageRemove).toHaveBeenCalledWith(["missing.jpg"]);
    expect(mocks.itemUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ confirmedFreedBytes: { increment: BigInt(0) } }),
    }));
    expect(mocks.itemUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "COMPLETED" }),
    }));
  });

  it("không hoàn tất nếu remove trả rỗng nhưng object vẫn tồn tại", async () => {
    mocks.itemFindUnique.mockResolvedValue({ id: "item-1", databaseDeletedAt: new Date(), attemptCount: 0,
      storageTargets: [{ bucket: "photos", path: "orders/228/photo.jpg", sizeBytes: 500 }] });
    mocks.storageRemove.mockResolvedValue({ data: [], error: null });
    mocks.storageInfo.mockResolvedValue({ data: { size: 500 }, error: null });
    await expect(drainItemStorage("item-1", new Date())).rejects.toThrow("STORAGE_DELETE_NOT_CONFIRMED");
    expect(mocks.itemUpdate).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "COMPLETED" }),
    }));
  });

  it("giữ snapshot đầy đủ qua nhiều batch dù các update chỉ cần xác nhận trả về id", async () => {
    const targets = Array.from({ length: 1001 }, (_, index) => ({
      bucket: "photos",
      path: `7/photo-${index}.jpg`,
      sizeBytes: 5,
    }));
    let persisted = {
      id: "item-1",
      databaseDeletedAt: new Date("2026-09-01T00:00:00Z"),
      attemptCount: 0,
      storageTargets: targets,
      confirmedFreedBytes: BigInt(0),
      status: "WAITING_STORAGE",
    };
    mocks.itemFindUnique.mockResolvedValue(persisted);
    mocks.itemUpdate.mockImplementation(async ({ data, select }) => {
      persisted = {
        ...persisted,
        ...data,
        confirmedFreedBytes: persisted.confirmedFreedBytes + (data.confirmedFreedBytes?.increment ?? BigInt(0)),
      };
      return select ? { id: persisted.id } : persisted;
    });
    mocks.storageRemove.mockImplementation(async (paths: string[]) => ({
      data: paths.map((name) => ({ name })),
      error: null,
    }));

    await drainItemStorage("item-1", new Date("2026-09-02T05:00:00Z"));

    expect(mocks.storageRemove).toHaveBeenCalledTimes(2);
    expect(mocks.storageRemove.mock.calls.map(([paths]) => paths.length)).toEqual([1000, 1]);
    expect(persisted).toMatchObject({
      status: "COMPLETED",
      attemptCount: 1,
      confirmedFreedBytes: BigInt(5005),
      storageTargets: targets.map((target) => ({ ...target, completed: true })),
    });
    expect(mocks.itemUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ select: { id: true } }));
  });

  it("chuẩn hóa URL legacy trong snapshot trước khi xóa và cộng dung lượng", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    try {
      const item = { id: "item-1", databaseDeletedAt: new Date(), attemptCount: 0,
        storageTargets: [{ bucket: "photos", path: "https://project.supabase.co/storage/v1/object/public/photos/orders/228/photo.jpg", sizeBytes: 500 }] };
      mocks.itemFindUnique.mockResolvedValue(item);
      mocks.itemUpdate.mockImplementation(async ({ data }) => ({ ...item, ...data }));
      mocks.storageRemove.mockResolvedValue({ data: [{ name: "orders/228/photo.jpg" }], error: null });
      await drainItemStorage("item-1", new Date());
      expect(mocks.storageRemove).toHaveBeenCalledWith(["orders/228/photo.jpg"]);
      expect(mocks.itemUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
        confirmedFreedBytes: { increment: BigInt(500) },
        storageTargets: [{ bucket: "photos", path: "orders/228/photo.jpg", sizeBytes: 500, completed: true }],
      }) }));
    } finally { vi.unstubAllEnvs(); }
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
      verificationVersion: "storage-delete-v2",
      verification: null,
      verifications: [],
      message: "Đã kiểm tra dung lượng.",
    });

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.persist).toHaveBeenCalledWith(currentMetrics, expect.objectContaining({ success: true }));
  });

  function claimedStorageItem(attemptCount = 1): StorageCleanupItem {
    const now = new Date("2026-09-24T00:00:00Z");
    return { id: "retry-item", runId: "retry-run", orderIdSnapshot: 7, orderCodeSnapshot: "DH007",
      orderStatusSnapshot: OrderStatus.DELIVERED, orderCreatedAt: now,
      storageTargets: [{ bucket: "photos", path: "orders/7/a.jpg", sizeBytes: 10 }],
      photoCount: 1, fileCount: 1, estimatedBytes: BigInt(10), confirmedFreedBytes: BigInt(0),
      status: StorageCleanupItemStatus.PROCESSING, attemptCount, nextAttemptAt: now,
      lockedAt: now, lockedBy: "worker", databaseDeletedAt: now, storageCompletedAt: null,
      lastError: null, createdAt: now, updatedAt: now };
  }

  function persistItem(item: StorageCleanupItem) {
    mocks.itemFindUnique.mockImplementation(async () => ({ ...item }));
    mocks.itemUpdate.mockImplementation(async ({ data, select }) => {
      const freed = item.confirmedFreedBytes + (data.confirmedFreedBytes?.increment ?? BigInt(0));
      Object.assign(item, data, { confirmedFreedBytes: freed });
      return select ? { id: item.id } : { ...item };
    });
    mocks.runUpdate.mockResolvedValue({ id: item.runId });
    mocks.storageRemove.mockResolvedValue({ data: [{ name: "orders/7/a.jpg" }], error: null });
  }

  it("resumes a storage retry after claim changed WAITING_STORAGE to PROCESSING", async () => {
    const item = claimedStorageItem();
    persistItem(item);
    await processClaimedItem(item, new Date());
    expect(mocks.databaseQuery).toHaveBeenCalled();
    expect(mocks.storageRemove).toHaveBeenCalledWith(["orders/7/a.jpg"]);
    expect(item).toMatchObject({ status: "COMPLETED", attemptCount: 2, confirmedFreedBytes: BigInt(10), lockedBy: null });
    expect(item.storageCompletedAt).not.toBeNull();
  });

  it("does not delete Storage or mark complete when a committed DB check finds remaining data", async () => {
    const item = claimedStorageItem();
    persistItem(item);
    mocks.databaseQuery.mockResolvedValue([{ remains: true }]);
    await processClaimedItem(item, new Date());
    expect(mocks.storageRemove).not.toHaveBeenCalled();
    expect(item).toMatchObject({ status: "WAITING_STORAGE", lastError: "DATABASE_DELETE_NOT_CONFIRMED", attemptCount: 2 });
    expect(item.storageCompletedAt).toBeNull();
  });

  it("verifies legacy completed flags and terminates after five failed checks", async () => {
    const item = claimedStorageItem(4);
    item.storageTargets = [{ bucket: "photos", path: "orders/7/a.jpg", sizeBytes: 10, completed: true }];
    persistItem(item);
    mocks.storageInfo.mockResolvedValue({ data: { size: 10 }, error: null });
    await processClaimedItem(item, new Date());
    expect(item).toMatchObject({ status: "FAILED", lastError: "STORAGE_DELETE_NOT_CONFIRMED", attemptCount: 5 });
    expect(item.storageCompletedAt).toBeNull();
  });

  it("does not finalize a run as complete without both phase confirmations", async () => {
    mocks.runFindMany.mockResolvedValue([{ id: "run-1" }]);
    mocks.itemFindMany.mockResolvedValue([{ ...claimedStorageItem(), status: "COMPLETED", storageCompletedAt: null }]);
    await finalizeCleanupRuns(metrics(BigInt(1), BigInt(1)));
    expect(mocks.runUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      status: "PARTIAL", failedCount: 1, lastError: "CLEANUP_VERIFICATION_INCOMPLETE",
    }) }));
  });

  it("reports a resumed run's Storage failure even after usage falls below 90%", async () => {
    const item = claimedStorageItem();
    persistItem(item);
    mocks.storageInfo.mockResolvedValue({ data: { size: 10 }, error: null });
    mocks.transaction.mockResolvedValueOnce(item).mockResolvedValue(null);
    mocks.measure.mockResolvedValue(metrics(BigInt(1), BigInt(700_000_000)));
    mocks.runFindMany.mockImplementation(async ({ where }) => where.id ? [{
      id: item.runId, status: "WAITING_STORAGE", requestedCount: 1, deletedCount: 1,
      failedCount: 0, lastError: "STORAGE_DELETE_NOT_CONFIRMED", _count: { items: 0 },
    }] : []);

    const result = await runStorageMaintenance();

    expect(result.processed).toBe(1);
    expect(result.runId).toBe(item.runId);
    expect(result.verification).toMatchObject({
      complete: false, fullyVerifiedCount: 0, databaseDeletedCount: 1, lastError: "STORAGE_DELETE_NOT_CONFIRMED",
    });
    expect(result.message).toContain("chưa hoàn tất");
    expect(mocks.persist).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      success: false, error: "STORAGE_DELETE_NOT_CONFIRMED",
    }));
  });

  it("bỏ qua đơn gốc còn khiếu nại mở và dọn trọn cụm khiếu nại + đơn KN đã đóng quá 30 ngày", async () => {
    const orderSeq: string[] = [];
    const mkTx = (complaintStatus: "INVESTIGATING" | "RESOLVED") => ({
      $queryRaw: vi.fn().mockResolvedValue([]),
      storageCleanupItem: {
        findUnique: vi.fn().mockResolvedValue({
          id: "item-kn",
          runId: "run-1",
          orderIdSnapshot: 10,
          databaseDeletedAt: null,
          lockedBy: "w1",
        }),
        update: vi.fn().mockResolvedValue({ id: "item-kn" }),
      },
      storageCleanupRun: { update: vi.fn().mockResolvedValue({ id: "run-1" }) },
      order: {
        findUnique: vi.fn().mockResolvedValue({
          id: 10,
          orderCode: "BH12345",
          orderStatus: OrderStatus.DELIVERED,
          createdAt: new Date("2026-01-01Z"),
          parentOrderId: null,
        }),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 99,
            orderStatus: OrderStatus.DELIVERED,
            createdAt: new Date("2026-01-05Z"),
            updatedAt: new Date("2026-01-06Z"),
          },
        ]),
        deleteMany: vi.fn().mockImplementation(async () => {
          orderSeq.push("delete-child-orders");
          return { count: 1 };
        }),
        delete: vi.fn().mockImplementation(async () => {
          orderSeq.push("delete-root-order");
          return { id: 10 };
        }),
      },
      orderComplaint: {
        findMany: vi.fn().mockResolvedValue([
          { id: 500, status: complaintStatus, updatedAt: new Date("2026-01-06Z") },
        ]),
        deleteMany: vi.fn().mockImplementation(async () => {
          orderSeq.push("delete-complaints");
          return { count: 1 };
        }),
      },
      orderComplaintPhoto: {
        findMany: vi.fn().mockResolvedValue([
          { filePath: "complaints/500/a.jpg", fileSize: 200, thumbnailPath: "complaints/500/a.jpg.thumb", thumbnailSize: 30 },
        ]),
      },
      deliveryEpod: {
        deleteMany: vi.fn().mockImplementation(async () => {
          orderSeq.push("delete-epod");
          return { count: 2 };
        }),
      },
      paymentIntent: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() },
      deliveryPhoto: { findMany: vi.fn().mockResolvedValue([{ filePath: "10/p.jpg", fileSize: 100, thumbnailPath: null, thumbnailSize: null }]) },
      paymentEvidenceFile: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() },
      paymentEvidenceUploadTicket: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() },
      orderStatusLog: { findMany: vi.fn().mockResolvedValue([]) },
      notificationEvent: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() },
      userNotification: { deleteMany: vi.fn() },
      paymentEvidenceSubmission: { deleteMany: vi.fn() },
      paymentAllocation: { deleteMany: vi.fn() },
      paymentReviewCase: { deleteMany: vi.fn() },
      paymentProviderRequest: { deleteMany: vi.fn() },
      paymentAuditEvent: { updateMany: vi.fn() },
    });

    const openTx = mkTx("INVESTIGATING");
    mocks.transaction.mockImplementationOnce(async (cb) => cb(openTx));
    await purgeOrderDatabase("item-kn", new Date("2026-09-02T05:00:00Z"));
    expect(openTx.storageCleanupItem.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: StorageCleanupItemStatus.SKIPPED, lastError: "COMPLAINT_CLUSTER_ACTIVE_OR_RECENT" }),
    }));
    expect(openTx.order.delete).not.toHaveBeenCalled();

    const closedTx = mkTx("RESOLVED");
    mocks.transaction.mockImplementationOnce(async (cb) => cb(closedTx));
    await purgeOrderDatabase("item-kn", new Date("2026-09-02T05:00:00Z"));
    expect(orderSeq).toEqual(["delete-epod", "delete-complaints", "delete-child-orders", "delete-root-order"]);
    expect(closedTx.storageCleanupItem.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        photoCount: 2,
        fileCount: 3,
      }),
    }));
  });
});
