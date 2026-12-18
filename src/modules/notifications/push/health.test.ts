import { PushDeliveryStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { getPushHealthSnapshot } from "./health";

const now = new Date("2026-08-20T12:00:00.000Z");

function database(input: {
  cronSuccessAt: Date | null;
  oldestOverdueAt?: Date | null;
  oldestProcessingLockedAt?: Date | null;
  lastError?: string | null;
}) {
  const findFirst = vi.fn()
    .mockResolvedValueOnce(
      input.oldestOverdueAt ? { nextAttemptAt: input.oldestOverdueAt } : null,
    )
    .mockResolvedValueOnce(
      input.oldestProcessingLockedAt ? { lockedAt: input.oldestProcessingLockedAt } : null,
    );
  return {
    pushWorkerState: {
      findUnique: vi.fn().mockResolvedValue({
        id: 1,
        lastCronAttemptAt: input.cronSuccessAt,
        lastCronSuccessAt: input.cronSuccessAt,
        lastImmediateAttemptAt: null,
        lastImmediateSuccessAt: null,
        lastError: input.lastError ?? null,
        lastClaimed: 1,
        lastSent: 1,
        lastRetried: 0,
        lastDead: 0,
        lastCancelled: 0,
        updatedAt: now,
      }),
    },
    pushDelivery: {
      groupBy: vi.fn().mockResolvedValue([
        { status: PushDeliveryStatus.PENDING, _count: { _all: 2 } },
        { status: PushDeliveryStatus.DEAD, _count: { _all: 3 } },
      ]),
      findFirst,
    },
  };
}

describe("push worker health policy", () => {
  it("healthy khi cron chạy trong cửa sổ 12 phút và không có delivery quá hạn", async () => {
    const result = await getPushHealthSnapshot(now, database({
      cronSuccessAt: new Date(now.getTime() - 6 * 60_000),
    }) as never);

    expect(result.healthy).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.queue.pending).toBe(2);
    expect(result.queue.dead).toBe(3);
  });

  it("tách cảnh báo cron chết và queue đã đến hạn nhưng backlog", async () => {
    const result = await getPushHealthSnapshot(now, database({
      cronSuccessAt: new Date(now.getTime() - 13 * 60_000),
      oldestOverdueAt: new Date(now.getTime() - 6 * 60_000),
    }) as never);

    expect(result.healthy).toBe(false);
    expect(result.reasons).toEqual(["CRON_STALE", "QUEUE_STALE"]);
  });

  it("cron chưa từng thành công trả CRON_STALE kể cả queue rỗng", async () => {
    const result = await getPushHealthSnapshot(now, database({
      cronSuccessAt: null,
    }) as never);

    expect(result.reasons).toEqual(["CRON_STALE"]);
  });

  it("dùng nextAttemptAt nên retry đang backoff trong tương lai không bị báo stale", async () => {
    const db = database({ cronSuccessAt: new Date(now.getTime() - 5 * 60_000) });

    const result = await getPushHealthSnapshot(now, db as never);

    expect(result.healthy).toBe(true);
    expect(db.pushDelivery.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({
        nextAttemptAt: { lte: new Date(now.getTime() - 5 * 60_000) },
      }),
    }));
  });

  it("báo riêng lỗi cấu hình và processing lock bị kẹt", async () => {
    const result = await getPushHealthSnapshot(now, database({
      cronSuccessAt: new Date(now.getTime() - 2 * 60_000),
      oldestProcessingLockedAt: new Date(now.getTime() - 7 * 60_000),
      lastError: "CONFIGURATION_ERROR",
    }) as never);

    expect(result.reasons).toEqual(["CONFIGURATION_ERROR", "PROCESSING_STALE"]);
    expect(result.queue.oldestProcessingAgeMs).toBe(7 * 60_000);
  });
});
