import "server-only";

import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import {
  DATABASE_LIMIT_BYTES,
  STORAGE_LIMIT_BYTES,
  percentage,
  usageLevel,
} from "../constants";
import type {
  CleanupItemDto,
  CleanupRunDetailDto,
  CleanupRunSummaryDto,
  StorageDashboardDto,
} from "../types";
import { measureStorageMetrics } from "./metrics";

const verifiedCount = { select: { items: { where: {
  status: "COMPLETED" as const, databaseDeletedAt: { not: null }, storageCompletedAt: { not: null },
} } } };

function serializeRun(run: {
  id: string;
  runDate: Date;
  trigger: CleanupRunSummaryDto["trigger"];
  status: CleanupRunSummaryDto["status"];
  requestedCount: number;
  deletedCount: number;
  skippedCount: number;
  failedCount: number;
  photoCount: number;
  fileCount: number;
  estimatedBytes: bigint;
  confirmedFreedBytes: bigint;
  startedAt: Date;
  finishedAt: Date | null;
  lastError: string | null;
  _count: { items: number };
}): CleanupRunSummaryDto {
  return {
    id: run.id,
    runDate: run.runDate.toISOString().slice(0, 10),
    trigger: run.trigger,
    status: run.status,
    requestedCount: run.requestedCount,
    deletedCount: run.deletedCount,
    completedCount: run._count.items,
    skippedCount: run.skippedCount,
    failedCount: run.failedCount,
    photoCount: run.photoCount,
    fileCount: run.fileCount,
    estimatedBytes: run.estimatedBytes.toString(),
    confirmedFreedBytes: run.confirmedFreedBytes.toString(),
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    lastError: run.lastError,
  };
}

export async function getStorageDashboard(): Promise<StorageDashboardDto> {
  await requireBusinessActionV1(BUSINESS_ACTIONS.STORAGE.DASHBOARD_VIEW, undefined);
  const [metrics, state, runs] = await Promise.all([
    measureStorageMetrics(),
    prisma.storageManagementState.findUnique({ where: { id: 1 } }),
    prisma.storageCleanupRun.findMany({ orderBy: { createdAt: "desc" }, take: 20, include: { _count: verifiedCount } }),
  ]);

  return {
    database: {
      usedBytes: metrics.databaseBytes.toString(),
      limitBytes: DATABASE_LIMIT_BYTES.toString(),
      percent: percentage(metrics.databaseBytes, DATABASE_LIMIT_BYTES),
      level: usageLevel(metrics.databaseBytes, DATABASE_LIMIT_BYTES),
    },
    storage: {
      usedBytes: metrics.storageBytes.toString(),
      limitBytes: STORAGE_LIMIT_BYTES.toString(),
      percent: percentage(metrics.storageBytes, STORAGE_LIMIT_BYTES),
      level: usageLevel(metrics.storageBytes, STORAGE_LIMIT_BYTES),
    },
    orderCount: metrics.orderCount,
    ordersByStatus: metrics.ordersByStatus,
    photoCount: metrics.photoCount,
    photoBytes: metrics.photoBytes.toString(),
    eligibleOrderCount: metrics.eligibleOrderCount,
    autoCleanupEnabled: process.env.STORAGE_AUTO_CLEANUP_ENABLED === "true",
    lastCheckedAt: state?.lastCheckedAt?.toISOString() ?? null,
    lastSucceededAt: state?.lastSucceededAt?.toISOString() ?? null,
    lastFailedAt: state?.lastFailedAt?.toISOString() ?? null,
    lastError: state?.lastError ?? null,
    runs: runs.map(serializeRun),
  };
}

export async function getStorageCleanupRun(runId: string): Promise<CleanupRunDetailDto | null> {
  await requireBusinessActionV1(BUSINESS_ACTIONS.STORAGE.CLEANUP_RUN_VIEW, undefined);
  if (!z.uuid().safeParse(runId).success) return null;
  const run = await prisma.storageCleanupRun.findUnique({
    where: { id: runId },
    include: {
      _count: verifiedCount,
      items: {
        orderBy: [{ orderCreatedAt: "asc" }, { orderIdSnapshot: "asc" }],
        select: {
          id: true,
          orderIdSnapshot: true,
          orderCodeSnapshot: true,
          orderStatusSnapshot: true,
          orderCreatedAt: true,
          status: true,
          databaseDeletedAt: true,
          storageCompletedAt: true,
          photoCount: true,
          fileCount: true,
          estimatedBytes: true,
          confirmedFreedBytes: true,
          attemptCount: true,
          lastError: true,
        },
      },
    },
  });
  if (!run) return null;

  const items: CleanupItemDto[] = run.items.map((item) => ({
    id: item.id,
    orderId: item.orderIdSnapshot,
    orderCode: item.orderCodeSnapshot,
    orderStatus: item.orderStatusSnapshot,
    orderCreatedAt: item.orderCreatedAt.toISOString(),
    status: item.status,
    databaseDeletedAt: item.databaseDeletedAt?.toISOString() ?? null,
    storageCompletedAt: item.storageCompletedAt?.toISOString() ?? null,
    photoCount: item.photoCount,
    fileCount: item.fileCount,
    estimatedBytes: item.estimatedBytes.toString(),
    confirmedFreedBytes: item.confirmedFreedBytes.toString(),
    attemptCount: item.attemptCount,
    lastError: item.lastError,
  }));

  return {
    ...serializeRun(run),
    databaseBytesBefore: run.databaseBytesBefore.toString(),
    storageBytesBefore: run.storageBytesBefore.toString(),
    databaseBytesAfter: run.databaseBytesAfter?.toString() ?? null,
    storageBytesAfter: run.storageBytesAfter?.toString() ?? null,
    items,
  };
}
