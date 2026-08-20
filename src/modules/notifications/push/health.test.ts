import { PushDeliveryStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { getPushHealthSnapshot } from "./health";

const now = new Date("2026-08-20T12:00:00.000Z");

function database(input: { cronSuccessAt: Date | null; oldestPendingAt: Date | null }) {
  return {
    pushWorkerState: {
      findUnique: vi.fn().mockResolvedValue({
        id: 1,
        lastCronAttemptAt: input.cronSuccessAt,
        lastCronSuccessAt: input.cronSuccessAt,
        lastImmediateAttemptAt: null,
        lastImmediateSuccessAt: null,
        lastError: null,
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
      findFirst: vi.fn().mockResolvedValue(
        input.oldestPendingAt ? { createdAt: input.oldestPendingAt } : null,
      ),
    },
  };
}

describe("push worker health policy", () => {
  it("healthy khi cron dưới 3 phút và queue dưới 5 phút", async () => {
    const result = await getPushHealthSnapshot(now, database({
      cronSuccessAt: new Date(now.getTime() - 2 * 60_000),
      oldestPendingAt: new Date(now.getTime() - 4 * 60_000),
    }) as never);

    expect(result.healthy).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(result.queue.pending).toBe(2);
    expect(result.queue.dead).toBe(3);
  });

  it("tách cảnh báo cron chết và queue backlog", async () => {
    const result = await getPushHealthSnapshot(now, database({
      cronSuccessAt: new Date(now.getTime() - 4 * 60_000),
      oldestPendingAt: new Date(now.getTime() - 6 * 60_000),
    }) as never);

    expect(result.healthy).toBe(false);
    expect(result.reasons).toEqual(["CRON_STALE", "QUEUE_STALE"]);
  });

  it("cron chưa từng thành công trả CRON_STALE kể cả queue rỗng", async () => {
    const result = await getPushHealthSnapshot(now, database({
      cronSuccessAt: null,
      oldestPendingAt: null,
    }) as never);

    expect(result.reasons).toEqual(["CRON_STALE"]);
  });
});
