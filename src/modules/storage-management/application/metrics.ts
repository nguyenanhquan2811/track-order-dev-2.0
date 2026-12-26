import "server-only";

import { OrderStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { cleanupCutoffs, eligibleRootOrderClusterWhere } from "../constants";

export interface StorageMetrics {
  databaseBytes: bigint;
  storageBytes: bigint;
  orderCount: number;
  ordersByStatus: Record<OrderStatus, number>;
  photoCount: number;
  photoBytes: bigint;
  eligibleOrderCount: number;
}

export async function measureStorageMetrics(now = new Date()): Promise<StorageMetrics> {
  const cutoffs = cleanupCutoffs(now);
  const [databaseRows, storageRows, orderGroups, photoAggregate, complaintPhotoAggregate, eligibleOrderCount] = await Promise.all([
    prisma.$queryRaw<Array<{ bytes: bigint }>>`SELECT pg_database_size(current_database())::bigint AS bytes`,
    prisma.$queryRaw<Array<{ bytes: bigint }>>`
      SELECT COALESCE(SUM(
        CASE WHEN COALESCE(metadata->>'size', '') ~ '^[0-9]+$'
          THEN (metadata->>'size')::bigint ELSE 0 END
      ), 0)::bigint AS bytes
      FROM storage.objects
    `,
    prisma.order.groupBy({ by: ["orderStatus"], _count: { _all: true } }),
    prisma.deliveryPhoto.aggregate({ _count: { _all: true }, _sum: { fileSize: true, thumbnailSize: true } }),
    typeof prisma.orderComplaintPhoto?.aggregate === "function"
      ? prisma.orderComplaintPhoto.aggregate({ _count: { _all: true }, _sum: { fileSize: true, thumbnailSize: true } })
      : Promise.resolve({ _count: { _all: 0 }, _sum: { fileSize: 0, thumbnailSize: 0 } }),
    prisma.order.count({
      where: eligibleRootOrderClusterWhere(cutoffs),
    }),
  ]);

  const ordersByStatus = Object.fromEntries(
    Object.values(OrderStatus).map((status) => [status, 0]),
  ) as Record<OrderStatus, number>;
  for (const group of orderGroups) ordersByStatus[group.orderStatus] = group._count._all;

  return {
    databaseBytes: databaseRows[0]?.bytes ?? BigInt(0),
    storageBytes: storageRows[0]?.bytes ?? BigInt(0),
    orderCount: Object.values(ordersByStatus).reduce((sum, count) => sum + count, 0),
    ordersByStatus,
    photoCount: photoAggregate._count._all + complaintPhotoAggregate._count._all,
    photoBytes:
      BigInt(photoAggregate._sum.fileSize ?? 0) +
      BigInt(photoAggregate._sum.thumbnailSize ?? 0) +
      BigInt(complaintPhotoAggregate._sum.fileSize ?? 0) +
      BigInt(complaintPhotoAggregate._sum.thumbnailSize ?? 0),
    eligibleOrderCount,
  };
}

export async function persistStorageState(
  metrics: StorageMetrics,
  input: { now: Date; success: boolean; error?: string | null },
) {
  const autoCleanupEnabled = process.env.STORAGE_AUTO_CLEANUP_ENABLED === "true";
  const common = {
    databaseBytes: metrics.databaseBytes,
    storageBytes: metrics.storageBytes,
    orderCount: metrics.orderCount,
    photoCount: metrics.photoCount,
    photoBytes: metrics.photoBytes,
    eligibleOrderCount: metrics.eligibleOrderCount,
    autoCleanupEnabled,
    lastCheckedAt: input.now,
  };

  return prisma.storageManagementState.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      ...common,
      lastSucceededAt: input.success ? input.now : null,
      lastFailedAt: input.success ? null : input.now,
      lastError: input.error ?? null,
    },
    update: {
      ...common,
      ...(input.success
        ? { lastSucceededAt: input.now, lastError: null }
        : { lastFailedAt: input.now, lastError: input.error ?? "Storage maintenance failed" }),
    },
  });
}
