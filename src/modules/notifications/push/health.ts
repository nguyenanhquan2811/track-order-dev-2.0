import "server-only";

import { PushDeliveryStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";

const CRON_STALE_MS = 3 * 60 * 1_000;
const QUEUE_STALE_MS = 5 * 60 * 1_000;

export interface PushHealthSnapshot {
  healthy: boolean;
  reasons: Array<"CRON_STALE" | "QUEUE_STALE">;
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
    oldestPendingAt: string | null;
    oldestPendingAgeMs: number | null;
  };
}

type HealthDatabase = Pick<typeof prisma, "pushWorkerState" | "pushDelivery">;

export async function getPushHealthSnapshot(
  now = new Date(),
  db: HealthDatabase = prisma,
): Promise<PushHealthSnapshot> {
  const [worker, grouped, oldestPending] = await Promise.all([
    db.pushWorkerState.findUnique({ where: { id: 1 } }),
    db.pushDelivery.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    db.pushDelivery.findFirst({
      where: { status: { in: [PushDeliveryStatus.PENDING, PushDeliveryStatus.RETRY] } },
      select: { createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const counts = new Map(grouped.map((row) => [row.status, row._count._all]));
  const oldestPendingAgeMs = oldestPending
    ? Math.max(0, now.getTime() - oldestPending.createdAt.getTime())
    : null;
  const cronStale = !worker?.lastCronSuccessAt
    || now.getTime() - worker.lastCronSuccessAt.getTime() > CRON_STALE_MS;
  const queueStale = oldestPendingAgeMs !== null && oldestPendingAgeMs > QUEUE_STALE_MS;
  const reasons: PushHealthSnapshot["reasons"] = [];
  if (cronStale) reasons.push("CRON_STALE");
  if (queueStale) reasons.push("QUEUE_STALE");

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
      oldestPendingAt: oldestPending?.createdAt.toISOString() ?? null,
      oldestPendingAgeMs,
    },
  };
}
