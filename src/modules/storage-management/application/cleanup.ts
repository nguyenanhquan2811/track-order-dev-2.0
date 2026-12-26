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
import { createSupabaseAdminWithSignal } from "@/lib/supabaseServer";
import {
  CLEANUP_LEASE_MINUTES,
  CLEANUP_ORDER_LIMIT,
  DATABASE_LIMIT_BYTES,
  STORAGE_LIMIT_BYTES,
  STORAGE_MAX_ATTEMPTS,
  cleanupCutoffs,
  eligibleRootOrderClusterWhere,
  hcmRunDate,
  isCleanupThresholdReached,
  isOrderCleanupEligible,
  storageRetryAt,
} from "../constants";
import type { StorageTarget } from "../types";
import { measureStorageMetrics, persistStorageState, type StorageMetrics } from "./metrics";
import { normalizeStoragePath, removeStorageObjectsVerified, verifyStorageObjectsAbsent } from "@/infrastructure/storageObjects";
import { verifyOrderDatabaseDeleted } from "./verifyDeletion";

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
          ...eligibleRootOrderClusterWhere(cutoffs),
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

export async function purgeOrderDatabase(itemId: string, now: Date, deadlineAt = Infinity): Promise<void> {
  const budget = Math.max(2, deadlineAt - Date.now());
  const maxWait = Math.min(5_000, Math.floor(budget / 4));
  await prisma.$transaction(async (tx) => {
    const item = await tx.storageCleanupItem.findUnique({ where: { id: itemId } });
    if (!item || item.databaseDeletedAt) return;

    await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${item.orderIdSnapshot} FOR UPDATE`;
    const order = await tx.order.findUnique({
      where: { id: item.orderIdSnapshot },
      select: { id: true, orderCode: true, orderStatus: true, createdAt: true, parentOrderId: true },
    });
    if (!order) {
      await skipItem(tx, item.id, item.runId, "ORDER_NOT_FOUND");
      return;
    }
    if (order.parentOrderId != null) {
      await skipItem(tx, item.id, item.runId, "CHILD_ORDER_SKIPPED");
      return;
    }
    if (!isOrderCleanupEligible(order, now)) {
      await skipItem(tx, item.id, item.runId, "ORDER_NO_LONGER_ELIGIBLE");
      return;
    }

    const cutoffs = cleanupCutoffs(now);
    const hasChildOrderFinder = typeof (tx.order as { findMany?: unknown }).findMany === "function";
    const hasComplaintFinder = typeof (tx as { orderComplaint?: { findMany?: unknown } }).orderComplaint?.findMany === "function";
    if (hasChildOrderFinder) {
      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "parentOrderId" = ${order.id} FOR UPDATE`;
    }
    const [childOrders, complaints] = await Promise.all([
      hasChildOrderFinder
        ? tx.order.findMany({
            where: { parentOrderId: order.id },
            select: { id: true, orderStatus: true, createdAt: true, updatedAt: true },
          })
        : Promise.resolve([]),
      hasComplaintFinder
        ? tx.orderComplaint.findMany({
            where: { orderId: order.id },
            select: { id: true, status: true, updatedAt: true },
          })
        : Promise.resolve([]),
    ]);

    const hasActiveOrRecentComplaint = complaints.some(
      (c) => (c.status !== "RESOLVED" && c.status !== "CANCELLED") || c.updatedAt > cutoffs.other,
    );
    const hasActiveOrRecentChildOrder = childOrders.some(
      (co) =>
        (co.orderStatus !== OrderStatus.DELIVERED && co.orderStatus !== OrderStatus.CANCELLED) ||
        co.createdAt > cutoffs.other ||
        co.updatedAt > cutoffs.other,
    );
    if (hasActiveOrRecentComplaint || hasActiveOrRecentChildOrder) {
      await skipItem(tx, item.id, item.runId, "COMPLAINT_CLUSTER_ACTIVE_OR_RECENT");
      return;
    }

    const childOrderIds = childOrders.map(({ id }) => id);
    const clusterOrderIds = [order.id, ...childOrderIds];
    const complaintIds = complaints.map(({ id }) => id);
    const orderFilter = childOrderIds.length > 0 ? { in: clusterOrderIds } : order.id;

    const paymentIntents = await tx.paymentIntent.findMany({
      where: { orderId: orderFilter },
      select: { id: true },
    });
    const paymentIntentIds = paymentIntents.map(({ id }) => id);
    const hasComplaintPhotoFinder =
      complaintIds.length > 0 &&
      typeof (tx as { orderComplaintPhoto?: { findMany?: unknown } }).orderComplaintPhoto?.findMany === "function";

    const [photos, complaintPhotos, evidenceFiles, uploadTickets, logs, events] = await Promise.all([
      tx.deliveryPhoto.findMany({
        where: { orderId: orderFilter },
        select: { filePath: true, fileSize: true, thumbnailPath: true, thumbnailSize: true },
      }),
      hasComplaintPhotoFinder
        ? tx.orderComplaintPhoto.findMany({
            where: { complaintId: { in: complaintIds } },
            select: { filePath: true, fileSize: true, thumbnailPath: true, thumbnailSize: true },
          })
        : Promise.resolve([]),
      tx.paymentEvidenceFile.findMany({
        where: { submission: { paymentIntent: { orderId: orderFilter } }, storageKey: { not: null } },
        select: { storageBucket: true, storageKey: true, sizeBytes: true },
      }),
      tx.paymentEvidenceUploadTicket.findMany({
        where: { paymentIntentId: { in: paymentIntentIds } },
        select: { storageBucket: true, storageKey: true, expectedSizeBytes: true },
      }),
      tx.orderStatusLog.findMany({ where: { orderId: orderFilter }, select: { id: true } }),
      tx.notificationEvent.findMany({ where: { orderId: orderFilter }, select: { id: true, logId: true } }),
    ]);

    const targets = dedupeTargets([
      ...photos.flatMap((photo) => [
        { bucket: "photos", path: photo.filePath, sizeBytes: photo.fileSize },
        ...(photo.thumbnailPath ? [{ bucket: "photos", path: photo.thumbnailPath, sizeBytes: photo.thumbnailSize ?? 0 }] : []),
      ]),
      ...complaintPhotos.flatMap((photo) => [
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
            { orderId: orderFilter },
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
        where: { OR: [{ orderId: orderFilter }, { paymentIntentId: { in: paymentIntentIds } }] },
      });
      await tx.paymentProviderRequest.deleteMany({ where: { paymentIntentId: { in: paymentIntentIds } } });
      await tx.paymentAuditEvent.updateMany({
        where: { OR: [{ orderId: orderFilter }, { paymentIntentId: { in: paymentIntentIds } }] },
        data: { orderId: null, paymentIntentId: null },
      });
      await tx.paymentIntent.deleteMany({ where: { id: { in: paymentIntentIds } } });
    } else {
      await tx.paymentReviewCase.deleteMany({ where: { orderId: orderFilter } });
      await tx.paymentAuditEvent.updateMany({ where: { orderId: orderFilter }, data: { orderId: null } });
    }

    if (typeof (tx as { deliveryEpod?: { deleteMany?: unknown } }).deliveryEpod?.deleteMany === "function") {
      await tx.deliveryEpod.deleteMany({ where: { orderId: orderFilter } });
    }
    if (complaintIds.length > 0 && typeof (tx as { orderComplaint?: { deleteMany?: unknown } }).orderComplaint?.deleteMany === "function") {
      await tx.orderComplaint.deleteMany({ where: { id: { in: complaintIds } } });
    }
    if (childOrderIds.length > 0 && typeof (tx.order as { deleteMany?: unknown }).deleteMany === "function") {
      await tx.order.deleteMany({ where: { id: { in: childOrderIds } } });
    }

    await tx.order.delete({ where: { id: order.id }, select: { id: true } });
    await tx.storageCleanupItem.update({
      where: { id: item.id },
      data: {
        orderCodeSnapshot: order.orderCode,
        orderStatusSnapshot: order.orderStatus,
        storageTargets: inputJson(targets),
        photoCount: photos.length + complaintPhotos.length,
        fileCount: targets.length,
        estimatedBytes,
        confirmedFreedBytes: BigInt(0),
        status: StorageCleanupItemStatus.PROCESSING,
        attemptCount: 0,
        nextAttemptAt: now,
        // Retain the claim between DB and Storage so another worker cannot
        // concurrently process the same snapshot before this attempt finishes.
        lockedAt: now,
        lockedBy: item.lockedBy,
        databaseDeletedAt: now,
        lastError: null,
      },
      select: { id: true },
    });
  }, { maxWait, timeout: Math.min(20_000, budget - maxWait) });
  invalidateDashboardCache();
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

export async function drainItemStorage(itemId: string, now: Date, deadlineAt = Infinity): Promise<void> {
  let item = await prisma.storageCleanupItem.findUnique({ where: { id: itemId } });
  if (!item || !item.databaseDeletedAt) return;
  const attemptCount = item.attemptCount + 1;
  await prisma.storageCleanupItem.update({ where: { id: item.id }, data: { attemptCount }, select: { id: true } });
  await verifyOrderDatabaseDeleted(item.orderIdSnapshot);
  let targets = parseTargets(item.storageTargets);
  const remaining = targets.filter((target) => !target.completed);
  const storage = createSupabaseAdminWithSignal(AbortSignal.timeout(
    Math.max(1, Math.min(15_000, deadlineAt - Date.now())),
  )).storage;
  // Completed flags may be legacy or left by an interrupted attempt. Recheck
  // these objects too before trusting the item as a whole.
  for (const bucket of new Set(targets.map((target) => target.bucket))) {
    await verifyStorageObjectsAbsent(storage.from(bucket),
      targets.filter((target) => target.bucket === bucket && target.completed).map((target) => target.path));
  }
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

  for (const bucket of new Set(remaining.map((target) => target.bucket))) {
    const bucketTargets = remaining.filter((target) => target.bucket === bucket);
    for (const chunk of chunks(bucketTargets, 1000)) {
      const removedPaths = await removeStorageObjectsVerified(
        storage.from(bucket), chunk.map((target) => target.path),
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
  error: unknown,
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
  const knownErrors = new Set(["STORAGE_REMOVE_FAILED", "STORAGE_DELETE_NOT_CONFIRMED", "INVALID_STORAGE_TARGET", "DATABASE_DELETE_NOT_CONFIRMED"]);
  const lastError = error instanceof Error && knownErrors.has(error.message)
    ? error.message : phase === "storage" ? "STORAGE_REMOVE_FAILED" : "DATABASE_PURGE_FAILED";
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
      lastError,
    },
    select: { id: true },
  });
  await prisma.storageCleanupRun.update({
    where: { id: item.runId },
    data: { lastError },
    select: { id: true },
  });
}

export async function processClaimedItem(
  item: NonNullable<Awaited<ReturnType<typeof claimCleanupItem>>>,
  now: Date,
  deadlineAt = Infinity,
) {
  try {
    if (!item.databaseDeletedAt) await purgeOrderDatabase(item.id, now, deadlineAt);
    const refreshed = await prisma.storageCleanupItem.findUnique({ where: { id: item.id } });
    if (refreshed?.databaseDeletedAt &&
        (refreshed.status === StorageCleanupItemStatus.PROCESSING || refreshed.status === StorageCleanupItemStatus.WAITING_STORAGE)) {
      await drainItemStorage(item.id, now, deadlineAt);
    }
  } catch (error) {
    const refreshed = await prisma.storageCleanupItem.findUnique({ where: { id: item.id } });
    await markItemFailure(refreshed ?? item, now, refreshed?.databaseDeletedAt ? "storage" : "database", error);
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
        storageCompletedAt: true,
        photoCount: true,
        fileCount: true,
        estimatedBytes: true,
        confirmedFreedBytes: true,
      },
    });
    const active = items.filter((item) => ["PENDING", "PROCESSING", "WAITING_STORAGE"].includes(item.status));
    const deletedCount = items.filter((item) => item.databaseDeletedAt !== null).length;
    const skippedCount = items.filter((item) => item.status === "SKIPPED").length;
    const unverifiedCompleted = items.filter((item) => item.status === "COMPLETED" &&
      (!item.databaseDeletedAt || !item.storageCompletedAt)).length;
    const failedCount = items.filter((item) => item.status === "FAILED").length + unverifiedCompleted;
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
        ...(unverifiedCompleted > 0 ? { lastError: "CLEANUP_VERIFICATION_INCOMPLETE" } : status === StorageCleanupRunStatus.COMPLETED ? { lastError: null } : {}),
        lockedAt: null,
        lockedBy: null,
      },
      select: { id: true },
    });
  }
}

async function processAvailableItems(deadlineAt: number, workerId: string, runIds: Set<string>): Promise<number> {
  let processed = 0;
  while (Date.now() < deadlineAt - 1_500) {
    const item = await claimCleanupItem(workerId, new Date());
    if (!item) break;
    runIds.add(item.runId);
    await processClaimedItem(item, new Date(), deadlineAt);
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
  const runIds = new Set<string>();

  try {
    // Treat the feature flag as an operational kill switch: cron/metrics keep
    // working while all destructive work (including unfinished runs) pauses.
    let processed = autoCleanupEnabled
      ? await processAvailableItems(deadlineAt, workerId, runIds)
      : 0;
    let metrics = await measureStorageMetrics(new Date());
    await finalizeCleanupRuns(metrics, new Date());
    const run = await createDailyCleanupRun(metrics, startedAt);
    if (run) runIds.add(run.id);
    if (autoCleanupEnabled) processed += await processAvailableItems(deadlineAt, workerId, runIds);
    if (processed > 0) metrics = await measureStorageMetrics(new Date());
    await finalizeCleanupRuns(metrics, new Date());
    // Include resumed runs even if their work has brought usage below 90%.
    const verifiedRuns = runIds.size ? await prisma.storageCleanupRun.findMany({
      where: { id: { in: [...runIds] } }, select: {
        id: true, status: true, requestedCount: true, deletedCount: true, failedCount: true, lastError: true,
        _count: { select: { items: { where: { status: "COMPLETED", databaseDeletedAt: { not: null }, storageCompletedAt: { not: null } } } } },
      },
    }) : [];
    const verifications = verifiedRuns.map(verifiedRun => ({
      runId: verifiedRun.id,
      status: verifiedRun.status,
      requestedCount: verifiedRun.requestedCount,
      databaseDeletedCount: verifiedRun.deletedCount,
      fullyVerifiedCount: verifiedRun._count.items,
      failedCount: verifiedRun.failedCount,
      complete: verifiedRun.status === "COMPLETED" && verifiedRun._count.items === verifiedRun.requestedCount,
      lastError: verifiedRun.lastError,
    }));
    const verification = verifications.find(result => result.runId === run?.id) ?? verifications[0] ?? null;
    const maintenanceError = verifications.find(result => result.lastError || result.failedCount);
    await persistStorageState(metrics, { now: new Date(),
      success: !maintenanceError,
      error: maintenanceError?.lastError ?? (maintenanceError ? "CLEANUP_VERIFICATION_INCOMPLETE" : null),
    });
    return {
      verificationVersion: "storage-delete-v2",
      verification,
      verifications,
      message: verifications.length
        ? verifications.every(result => result.complete) ? "Đã xác nhận xóa dữ liệu và tệp của đợt cleanup." : "Cleanup chưa hoàn tất; xem kết quả xác minh và lỗi cần thử lại."
        : "Đã kiểm tra dung lượng.",
      processed,
      runId: run?.id ?? verification?.runId ?? null,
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
