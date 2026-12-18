import "server-only";

import { PushDeliveryStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";

// Cron chạy mỗi 5 phút; 12 phút cho phép một lượt trễ mà không báo động giả.
const CRON_STALE_MS = 12 * 60 * 1_000;
const QUEUE_OVERDUE_GRACE_MS = 5 * 60 * 1_000;
// Worker reclaim lock sau 5 phút; health cho thêm 1 phút trước khi cảnh báo.
const PROCESSING_STALE_MS = 6 * 60 * 1_000;

export interface PushHealthSnapshot {
  healthy: boolean;
  reasons: Array<"CONFIGURATION_ERROR" | "CRON_STALE" | "QUEUE_STALE" | "PROCESSING_STALE">;
  checkedAt: string;
  worker: {
    lastCronAttemptAt: string | null;
    lastCronSuccessAt: string | null;
    lastImmediateAttemptAt: string | null;
    lastImmediateSuccessAt: string | null;
    lastError: string | null;
    lastClaimed: number;
    lastSent: number;
    lastRetried: number;
    lastDead: number;
    lastCancelled: number;
  } | null;
  queue: {
    pending: number;
    processing: number;
    retry: number;
    dead: number;
    cancelled: number;
    oldestOverdueAt: string | null;
    oldestOverdueAgeMs: number | null;
    oldestProcessingLockedAt: string | null;
    oldestProcessingAgeMs: number | null;
  };
}

type HealthDatabase = Pick<typeof prisma, "pushWorkerState" | "pushDelivery">;

export async function getPushHealthSnapshot(
  now = new Date(),
  db: HealthDatabase = prisma,
): Promise<PushHealthSnapshot> {
  const queueOverdueBefore = new Date(now.getTime() - QUEUE_OVERDUE_GRACE_MS);
  const processingStaleBefore = new Date(now.getTime() - PROCESSING_STALE_MS);
  const [worker, grouped, oldestOverdue, oldestProcessing] = await Promise.all([
    db.pushWorkerState.findUnique({ where: { id: 1 } }),
    db.pushDelivery.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    db.pushDelivery.findFirst({
      where: {
        status: { in: [PushDeliveryStatus.PENDING, PushDeliveryStatus.RETRY] },
        nextAttemptAt: { lte: queueOverdueBefore },
      },
      select: { nextAttemptAt: true },
      orderBy: { nextAttemptAt: "asc" },
    }),
    db.pushDelivery.findFirst({
      where: {
        status: PushDeliveryStatus.PROCESSING,
        lockedAt: { lte: processingStaleBefore },
      },
      select: { lockedAt: true },
      orderBy: { lockedAt: "asc" },
    }),
  ]);

  const counts = new Map(grouped.map((row) => [row.status, row._count._all]));
  const oldestOverdueAgeMs = oldestOverdue
    ? Math.max(0, now.getTime() - oldestOverdue.nextAttemptAt.getTime())
    : null;
  const oldestProcessingAgeMs = oldestProcessing?.lockedAt
    ? Math.max(0, now.getTime() - oldestProcessing.lockedAt.getTime())
    : null;
  const configurationError = worker?.lastError === "CONFIGURATION_ERROR";
  const cronStale = !worker?.lastCronSuccessAt
    || now.getTime() - worker.lastCronSuccessAt.getTime() > CRON_STALE_MS;
  const queueStale = oldestOverdue !== null;
  const processingStale = oldestProcessing !== null;
  const reasons: PushHealthSnapshot["reasons"] = [];
  if (configurationError) reasons.push("CONFIGURATION_ERROR");
  if (cronStale) reasons.push("CRON_STALE");
  if (queueStale) reasons.push("QUEUE_STALE");
  if (processingStale) reasons.push("PROCESSING_STALE");

  return {
    healthy: reasons.length === 0,
    reasons,
    checkedAt: now.toISOString(),
    worker: worker ? {
      lastCronAttemptAt: worker.lastCronAttemptAt?.toISOString() ?? null,
      lastCronSuccessAt: worker.lastCronSuccessAt?.toISOString() ?? null,
      lastImmediateAttemptAt: worker.lastImmediateAttemptAt?.toISOString() ?? null,
      lastImmediateSuccessAt: worker.lastImmediateSuccessAt?.toISOString() ?? null,
      lastError: worker.lastError,
      lastClaimed: worker.lastClaimed,
      lastSent: worker.lastSent,
      lastRetried: worker.lastRetried,
      lastDead: worker.lastDead,
      lastCancelled: worker.lastCancelled,
    } : null,
    queue: {
      pending: counts.get(PushDeliveryStatus.PENDING) ?? 0,
      processing: counts.get(PushDeliveryStatus.PROCESSING) ?? 0,
      retry: counts.get(PushDeliveryStatus.RETRY) ?? 0,
      dead: counts.get(PushDeliveryStatus.DEAD) ?? 0,
      cancelled: counts.get(PushDeliveryStatus.CANCELLED) ?? 0,
      oldestOverdueAt: oldestOverdue?.nextAttemptAt.toISOString() ?? null,
      oldestOverdueAgeMs,
      oldestProcessingLockedAt: oldestProcessing?.lockedAt?.toISOString() ?? null,
      oldestProcessingAgeMs,
    },
  };
}
