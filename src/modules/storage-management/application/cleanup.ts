import "server-only";
import { invalidateDashboardCache } from "@/modules/orders/server/dashboardCache";

import { randomUUID } from "node:crypto";
import {
  OrderStatus,
  Prisma,
  StorageCleanupItemStatus,
  StorageCleanupRunStatus,
  StorageCleanupTrigger,
} from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { supabaseAdmin } from "@/lib/supabaseServer";
import {
  CLEANUP_LEASE_MINUTES,
  CLEANUP_ORDER_LIMIT,
  DATABASE_LIMIT_BYTES,
  STORAGE_LIMIT_BYTES,
  STORAGE_MAX_ATTEMPTS,
  cleanupCutoffs,
  hcmRunDate,
  isCleanupThresholdReached,
  isOrderCleanupEligible,
  storageRetryAt,
} from "../constants";
import type { StorageTarget } from "../types";
import { measureStorageMetrics, persistStorageState, type StorageMetrics } from "./metrics";
import { normalizeStoragePath, removeStorageObjectsVerified } from "./storageObjects";

const DATABASE_MAX_ATTEMPTS = 5;

function inputJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function parseTargets(value: Prisma.JsonValue): StorageTarget[] {
  if (!Array.isArray(value)) throw new Error("INVALID_STORAGE_TARGET");
  return value.flatMap((target) => {
    if (!target || typeof target !== "object" || Array.isArray(target)) throw new Error("INVALID_STORAGE_TARGET");
    const record = target as Record<string, unknown>;
    if (typeof record.bucket !== "string" || typeof record.path !== "string") throw new Error("INVALID_STORAGE_TARGET");
    const sizeBytes = typeof record.sizeBytes === "number" && Number.isFinite(record.sizeBytes)
      ? Math.max(0, Math.trunc(record.sizeBytes))
      : 0;
    return [{
      bucket: record.bucket,
      path: normalizeStoragePath(record.bucket, record.path, process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""),
      sizeBytes,
      completed: record.completed === true,
    }];
  });
}

function dedupeTargets(targets: StorageTarget[]): StorageTarget[] {
  const unique = new Map<string, StorageTarget>();
  for (const target of targets) {
    const path = normalizeStoragePath(target.bucket, target.path, process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    const key = `${target.bucket}\u0000${path}`;
    const current = unique.get(key);
    if (!current || target.sizeBytes > current.sizeBytes) unique.set(key, { ...target, path });
  }
  return [...unique.values()];
}

function triggerForMetrics(metrics: StorageMetrics): StorageCleanupTrigger | null {
  const database = isCleanupThresholdReached(metrics.databaseBytes, DATABASE_LIMIT_BYTES);
  const storage = isCleanupThresholdReached(metrics.storageBytes, STORAGE_LIMIT_BYTES);
  if (database && storage) return StorageCleanupTrigger.BOTH;
  if (database) return StorageCleanupTrigger.DATABASE;
  if (storage) return StorageCleanupTrigger.STORAGE;
  return null;
}

export async function createDailyCleanupRun(metrics: StorageMetrics, now = new Date()) {
  if (process.env.STORAGE_AUTO_CLEANUP_ENABLED !== "true") return null;
  const trigger = triggerForMetrics(metrics);
  if (!trigger) return null;
  const runDate = hcmRunDate(now);
  const cutoffs = cleanupCutoffs(now);

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('storage-cleanup-daily-run'))::text`;
      const existing = await tx.storageCleanupRun.findUnique({ where: { runDate } });
      if (existing) return existing;

      const activeSnapshots = await tx.storageCleanupItem.findMany({
        where: {
          status: {
            in: [
              StorageCleanupItemStatus.PENDING,
              StorageCleanupItemStatus.PROCESSING,
              StorageCleanupItemStatus.WAITING_STORAGE,
            ],
          },
        },
        select: { orderIdSnapshot: true },
      });
      const candidates = await tx.order.findMany({
        where: {
          id: { notIn: activeSnapshots.map((item) => item.orderIdSnapshot) },
          OR: [
            { orderStatus: OrderStatus.CANCELLED, createdAt: { lte: cutoffs.cancelled } },
            { orderStatus: { not: OrderStatus.CANCELLED }, createdAt: { lte: cutoffs.other } },
          ],
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: CLEANUP_ORDER_LIMIT,
        select: { id: true, orderCode: true, orderStatus: true, createdAt: true },
      });

      return tx.storageCleanupRun.create({
        data: {
          runDate,
          trigger,
          status: candidates.length > 0
            ? StorageCleanupRunStatus.PENDING
            : StorageCleanupRunStatus.COMPLETED,
          databaseBytesBefore: metrics.databaseBytes,
          storageBytesBefore: metrics.storageBytes,
          databaseBytesAfter: candidates.length === 0 ? metrics.databaseBytes : null,
          storageBytesAfter: candidates.length === 0 ? metrics.storageBytes : null,
          requestedCount: candidates.length,
          finishedAt: candidates.length === 0 ? now : null,
          items: {
            create: candidates.map((order) => ({
              orderIdSnapshot: order.id,
              orderCodeSnapshot: order.orderCode,
              orderStatusSnapshot: order.orderStatus,
              orderCreatedAt: order.createdAt,
            })),
          },
        },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return prisma.storageCleanupRun.findUnique({ where: { runDate } });
    }
    throw error;
  }
}

async function claimCleanupItem(workerId: string, now: Date) {
  const staleAt = new Date(now.getTime() - CLEANUP_LEASE_MINUTES * 60 * 1000);
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT item."id"
      FROM "storage_cleanup_items" item
      JOIN "storage_cleanup_runs" run ON run."id" = item."runId"
      WHERE run."status" IN ('PENDING', 'PROCESSING', 'WAITING_STORAGE')
        AND (
          (item."status" IN ('PENDING', 'WAITING_STORAGE') AND item."nextAttemptAt" <= ${now})
          OR (item."status" = 'PROCESSING' AND item."lockedAt" < ${staleAt})
        )
      ORDER BY
        CASE WHEN item."status" = 'WAITING_STORAGE' THEN 0 ELSE 1 END,
        item."nextAttemptAt" ASC,
        item."createdAt" ASC
      FOR UPDATE OF item SKIP LOCKED
      LIMIT 1
    `);
    const id = rows[0]?.id;
    if (!id) return null;
    const item = await tx.storageCleanupItem.update({
      where: { id },
      data: { status: StorageCleanupItemStatus.PROCESSING, lockedAt: now, lockedBy: workerId },
    });
    await tx.storageCleanupRun.update({
      where: { id: item.runId },
      data: { status: StorageCleanupRunStatus.PROCESSING, lockedAt: now, lockedBy: workerId },
      select: { id: true },
    });
    return item;
  });
}

async function skipItem(tx: Prisma.TransactionClient, itemId: string, runId: string, reason: string) {
  await tx.storageCleanupItem.update({
    where: { id: itemId },
    data: {
      status: StorageCleanupItemStatus.SKIPPED,
      lockedAt: null,
      lockedBy: null,
      lastError: reason,
    },
    select: { id: true },
  });
  await tx.storageCleanupRun.update({ where: { id: runId }, data: { lastError: reason }, select: { id: true } });
}

export async function purgeOrderDatabase(itemId: string, now: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const item = await tx.storageCleanupItem.findUnique({ where: { id: itemId } });
    if (!item || item.databaseDeletedAt) return;

    await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${item.orderIdSnapshot} FOR UPDATE`;
    const order = await tx.order.findUnique({
      where: { id: item.orderIdSnapshot },
      select: { id: true, orderCode: true, orderStatus: true, createdAt: true },
    });
    if (!order) {
      await skipItem(tx, item.id, item.runId, "ORDER_NOT_FOUND");
      return;
    }
    if (!isOrderCleanupEligible(order, now)) {
      await skipItem(tx, item.id, item.runId, "ORDER_NO_LONGER_ELIGIBLE");
      return;
    }

    const paymentIntents = await tx.paymentIntent.findMany({
      where: { orderId: order.id },
      select: { id: true },
    });
    const paymentIntentIds = paymentIntents.map(({ id }) => id);
    const [photos, evidenceFiles, uploadTickets, logs, events] = await Promise.all([
      tx.deliveryPhoto.findMany({
        where: { orderId: order.id },
        select: { filePath: true, fileSize: true, thumbnailPath: true, thumbnailSize: true },
      }),
      tx.paymentEvidenceFile.findMany({
        where: { submission: { paymentIntent: { orderId: order.id } }, storageKey: { not: null } },
        select: { storageBucket: true, storageKey: true, sizeBytes: true },
      }),
      tx.paymentEvidenceUploadTicket.findMany({
        where: { paymentIntentId: { in: paymentIntentIds } },
        select: { storageBucket: true, storageKey: true, expectedSizeBytes: true },
      }),
      tx.orderStatusLog.findMany({ where: { orderId: order.id }, select: { id: true } }),
      tx.notificationEvent.findMany({ where: { orderId: order.id }, select: { id: true, logId: true } }),
    ]);

    const targets = dedupeTargets([
      ...photos.flatMap((photo) => [
        { bucket: "photos", path: photo.filePath, sizeBytes: photo.fileSize },
        ...(photo.thumbnailPath ? [{ bucket: "photos", path: photo.thumbnailPath, sizeBytes: photo.thumbnailSize ?? 0 }] : []),
      ]),
      ...evidenceFiles.flatMap((file) => file.storageKey
        ? [{ bucket: file.storageBucket, path: file.storageKey, sizeBytes: file.sizeBytes }]
        : []),
      ...uploadTickets.map((ticket) => ({
        bucket: ticket.storageBucket,
        path: ticket.storageKey,
        sizeBytes: ticket.expectedSizeBytes,
      })),
    ]);
    const estimatedBytes = targets.reduce((sum, target) => sum + BigInt(target.sizeBytes), BigInt(0));
    const logIds = logs.map(({ id }) => id);
    const eventIds = events.map(({ id }) => id);

    if (logIds.length > 0 || eventIds.length > 0) {
      await tx.userNotification.deleteMany({
        where: {
          OR: [
            ...(logIds.length > 0 ? [{ logId: { in: logIds } }] : []),
            ...(eventIds.length > 0 ? [{ eventId: { in: eventIds } }] : []),
          ],
        },
      });
      await tx.notificationEvent.deleteMany({
        where: {
          OR: [
            { orderId: order.id },
            ...(logIds.length > 0 ? [{ logId: { in: logIds } }] : []),
          ],
        },
      });
    }

    if (paymentIntentIds.length > 0) {
      await tx.paymentEvidenceFile.deleteMany({
        where: { submission: { paymentIntentId: { in: paymentIntentIds } } },
      });
      await tx.paymentEvidenceSubmission.deleteMany({
        where: { paymentIntentId: { in: paymentIntentIds } },
      });
      await tx.paymentEvidenceUploadTicket.deleteMany({
        where: { paymentIntentId: { in: paymentIntentIds } },
      });
      await tx.paymentAllocation.deleteMany({ where: { paymentIntentId: { in: paymentIntentIds } } });
      await tx.paymentReviewCase.deleteMany({
        where: { OR: [{ orderId: order.id }, { paymentIntentId: { in: paymentIntentIds } }] },
      });
      await tx.paymentProviderRequest.deleteMany({ where: { paymentIntentId: { in: paymentIntentIds } } });
      await tx.paymentAuditEvent.updateMany({
        where: { OR: [{ orderId: order.id }, { paymentIntentId: { in: paymentIntentIds } }] },
        data: { orderId: null, paymentIntentId: null },
      });
      await tx.paymentIntent.deleteMany({ where: { id: { in: paymentIntentIds } } });
    } else {
      await tx.paymentReviewCase.deleteMany({ where: { orderId: order.id } });
      await tx.paymentAuditEvent.updateMany({ where: { orderId: order.id }, data: { orderId: null } });
    }

    await tx.order.delete({ where: { id: order.id }, select: { id: true } });
    await tx.storageCleanupItem.update({
      where: { id: item.id },
      data: {
        orderCodeSnapshot: order.orderCode,
        orderStatusSnapshot: order.orderStatus,
        storageTargets: inputJson(targets),
        photoCount: photos.length,
        fileCount: targets.length,
        estimatedBytes,
        confirmedFreedBytes: BigInt(0),
        status: StorageCleanupItemStatus.WAITING_STORAGE,
        attemptCount: 0,
        nextAttemptAt: now,
        lockedAt: null,
        lockedBy: null,
        databaseDeletedAt: now,
        lastError: null,
      },
      select: { id: true },
    });
  }, { timeout: 20_000 });
  invalidateDashboardCache();
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

export async function drainItemStorage(itemId: string, now: Date): Promise<void> {
  let item = await prisma.storageCleanupItem.findUnique({ where: { id: itemId } });
  if (!item || !item.databaseDeletedAt) return;
  let targets = parseTargets(item.storageTargets);
  const remaining = targets.filter((target) => !target.completed);
  if (remaining.length === 0) {
    await prisma.storageCleanupItem.update({
      where: { id: item.id },
      data: {
        status: StorageCleanupItemStatus.COMPLETED,
        storageCompletedAt: now,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      },
      select: { id: true },
    });
    return;
  }

  const attemptCount = item.attemptCount + 1;
  await prisma.storageCleanupItem.update({ where: { id: item.id }, data: { attemptCount }, select: { id: true } });

  for (const bucket of new Set(remaining.map((target) => target.bucket))) {
    const bucketTargets = remaining.filter((target) => target.bucket === bucket);
    for (const chunk of chunks(bucketTargets, 1000)) {
      const removedPaths = await removeStorageObjectsVerified(
        supabaseAdmin.storage.from(bucket), chunk.map((target) => target.path),
      );
      const freed = chunk.reduce(
        (sum, target) => sum + (removedPaths.has(target.path) ? BigInt(target.sizeBytes) : BigInt(0)),
        BigInt(0),
      );
      const completedKeys = new Set(chunk.map((target) => `${target.bucket}\u0000${target.path}`));
      targets = targets.map((target) => completedKeys.has(`${target.bucket}\u0000${target.path}`)
        ? { ...target, completed: true }
        : target);
      item = await prisma.storageCleanupItem.update({
        where: { id: item.id },
        data: {
          storageTargets: inputJson(targets),
          confirmedFreedBytes: { increment: freed },
        },
      });
    }
  }

  await prisma.storageCleanupItem.update({
    where: { id: item.id },
    data: {
      status: StorageCleanupItemStatus.COMPLETED,
      storageCompletedAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      lastError: null,
    },
    select: { id: true },
  });
}

async function markItemFailure(
  item: NonNullable<Awaited<ReturnType<typeof claimCleanupItem>>>,
  now: Date,
  phase: "database" | "storage",
) {
  if (!item) return;
  // Storage attempts are incremented immediately before the network call so a
  // process crash still consumes an attempt. Database attempts are incremented
  // here because the transaction rolls back on failure.
  const attemptCount = phase === "storage"
    ? Math.max(1, item.attemptCount)
    : item.attemptCount + 1;
  const maxAttempts = phase === "storage" ? STORAGE_MAX_ATTEMPTS : DATABASE_MAX_ATTEMPTS;
  const terminal = attemptCount >= maxAttempts;
  await prisma.storageCleanupItem.update({
    where: { id: item.id },
    data: {
      attemptCount,
      status: terminal
        ? StorageCleanupItemStatus.FAILED
        : phase === "storage"
          ? StorageCleanupItemStatus.WAITING_STORAGE
          : StorageCleanupItemStatus.PENDING,
      nextAttemptAt: storageRetryAt(now, attemptCount),
      lockedAt: null,
      lockedBy: null,
      lastError: phase === "storage" ? "STORAGE_REMOVE_FAILED" : "DATABASE_PURGE_FAILED",
    },
    select: { id: true },
  });
  await prisma.storageCleanupRun.update({
    where: { id: item.runId },
    data: { lastError: phase === "storage" ? "STORAGE_REMOVE_FAILED" : "DATABASE_PURGE_FAILED" },
    select: { id: true },
  });
}

async function processClaimedItem(
  item: NonNullable<Awaited<ReturnType<typeof claimCleanupItem>>>,
  now: Date,
) {
  try {
    if (!item.databaseDeletedAt) await purgeOrderDatabase(item.id, now);
    const refreshed = await prisma.storageCleanupItem.findUnique({ where: { id: item.id } });
    if (refreshed?.status === StorageCleanupItemStatus.WAITING_STORAGE) {
      await drainItemStorage(item.id, now);
    }
  } catch (error) {
    const refreshed = await prisma.storageCleanupItem.findUnique({ where: { id: item.id } });
    await markItemFailure(refreshed ?? item, now, refreshed?.databaseDeletedAt ? "storage" : "database");
    logger.warn("Storage cleanup item scheduled for retry", {
      orderId: item.orderIdSnapshot,
      phase: refreshed?.databaseDeletedAt ? "storage" : "database",
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
  }
}

export async function finalizeCleanupRuns(metrics?: StorageMetrics, now = new Date()) {
  const runs = await prisma.storageCleanupRun.findMany({
    where: { status: { in: ["PENDING", "PROCESSING", "WAITING_STORAGE"] } },
    select: { id: true },
  });
  for (const run of runs) {
    const items = await prisma.storageCleanupItem.findMany({
      where: { runId: run.id },
      select: {
        status: true,
        databaseDeletedAt: true,
        photoCount: true,
        fileCount: true,
        estimatedBytes: true,
        confirmedFreedBytes: true,
      },
    });
    const active = items.filter((item) => ["PENDING", "PROCESSING", "WAITING_STORAGE"].includes(item.status));
    const deletedCount = items.filter((item) => item.databaseDeletedAt !== null).length;
    const skippedCount = items.filter((item) => item.status === "SKIPPED").length;
    const failedCount = items.filter((item) => item.status === "FAILED").length;
    const totals = items.reduce((sum, item) => ({
      photoCount: sum.photoCount + item.photoCount,
      fileCount: sum.fileCount + item.fileCount,
      estimatedBytes: sum.estimatedBytes + item.estimatedBytes,
      confirmedFreedBytes: sum.confirmedFreedBytes + item.confirmedFreedBytes,
    }), {
      photoCount: 0,
      fileCount: 0,
      estimatedBytes: BigInt(0),
      confirmedFreedBytes: BigInt(0),
    });

    if (active.length > 0) {
      await prisma.storageCleanupRun.update({
        where: { id: run.id },
        data: {
          status: active.some((item) => item.status === "WAITING_STORAGE")
            ? StorageCleanupRunStatus.WAITING_STORAGE
            : StorageCleanupRunStatus.PROCESSING,
          deletedCount,
          skippedCount,
          failedCount,
          ...totals,
          lockedAt: null,
          lockedBy: null,
        },
        select: { id: true },
      });
      continue;
    }

    const status = failedCount === 0 && skippedCount === 0
      ? StorageCleanupRunStatus.COMPLETED
      : deletedCount > 0 || skippedCount > 0
        ? StorageCleanupRunStatus.PARTIAL
        : StorageCleanupRunStatus.FAILED;
    await prisma.storageCleanupRun.update({
      where: { id: run.id },
      data: {
        status,
        deletedCount,
        skippedCount,
        failedCount,
        ...totals,
        databaseBytesAfter: metrics?.databaseBytes,
        storageBytesAfter: metrics?.storageBytes,
        finishedAt: now,
        lockedAt: null,
        lockedBy: null,
      },
      select: { id: true },
    });
  }
}

async function processAvailableItems(deadlineAt: number, workerId: string): Promise<number> {
  let processed = 0;
  while (Date.now() < deadlineAt - 1_500) {
    const item = await claimCleanupItem(workerId, new Date());
    if (!item) break;
    await processClaimedItem(item, new Date());
    processed += 1;
  }
  return processed;
}

export async function runStorageMaintenance(
  input: { now?: Date; deadlineMs?: number } = {},
) {
  const startedAt = input.now ?? new Date();
  const deadlineAt = Date.now() + (input.deadlineMs ?? 45_000);
  const workerId = randomUUID();
  const autoCleanupEnabled = process.env.STORAGE_AUTO_CLEANUP_ENABLED === "true";

  try {
    // Treat the feature flag as an operational kill switch: cron/metrics keep
    // working while all destructive work (including unfinished runs) pauses.
    let processed = autoCleanupEnabled
      ? await processAvailableItems(deadlineAt, workerId)
      : 0;
    let metrics = await measureStorageMetrics(new Date());
    await finalizeCleanupRuns(metrics, new Date());
    const run = await createDailyCleanupRun(metrics, startedAt);
    if (autoCleanupEnabled) processed += await processAvailableItems(deadlineAt, workerId);
    if (processed > 0) metrics = await measureStorageMetrics(new Date());
    await finalizeCleanupRuns(metrics, new Date());
    await persistStorageState(metrics, { now: new Date(), success: true });
    return {
      processed,
      runId: run?.id ?? null,
      databaseBytes: metrics.databaseBytes.toString(),
      storageBytes: metrics.storageBytes.toString(),
      autoCleanupEnabled,
    };
  } catch (error) {
    await prisma.storageManagementState.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        lastCheckedAt: new Date(),
        lastFailedAt: new Date(),
        lastError: "STORAGE_MAINTENANCE_FAILED",
        autoCleanupEnabled,
      },
      update: {
        lastCheckedAt: new Date(),
        lastFailedAt: new Date(),
        lastError: "STORAGE_MAINTENANCE_FAILED",
        autoCleanupEnabled,
      },
      select: { id: true },
    }).catch(() => undefined);
    logger.error("Storage maintenance failed", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    throw error;
  }
}
