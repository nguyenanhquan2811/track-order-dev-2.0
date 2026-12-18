import type { OrderStatus, StorageCleanupItemStatus, StorageCleanupRunStatus, StorageCleanupTrigger } from "@prisma/client";

export interface StorageTarget {
  bucket: string;
  path: string;
  sizeBytes: number;
  completed?: boolean;
}

export interface StorageUsageDto {
  usedBytes: string;
  limitBytes: string;
  percent: number;
  level: "normal" | "warning" | "cleanup";
}

export interface CleanupRunSummaryDto {
  id: string;
  runDate: string;
  trigger: StorageCleanupTrigger;
  status: StorageCleanupRunStatus;
  requestedCount: number;
  deletedCount: number;
  completedCount: number;
  skippedCount: number;
  failedCount: number;
  photoCount: number;
  fileCount: number;
  estimatedBytes: string;
  confirmedFreedBytes: string;
  startedAt: string;
  finishedAt: string | null;
  lastError: string | null;
}

export interface CleanupItemDto {
  id: string;
  orderId: number;
  orderCode: string;
  orderStatus: OrderStatus;
  orderCreatedAt: string;
  status: StorageCleanupItemStatus;
  databaseDeletedAt: string | null;
  storageCompletedAt: string | null;
  photoCount: number;
  fileCount: number;
  estimatedBytes: string;
  confirmedFreedBytes: string;
  attemptCount: number;
  lastError: string | null;
}

export interface StorageDashboardDto {
  database: StorageUsageDto;
  storage: StorageUsageDto;
  orderCount: number;
  ordersByStatus: Record<OrderStatus, number>;
  photoCount: number;
  photoBytes: string;
  eligibleOrderCount: number;
  autoCleanupEnabled: boolean;
  lastCheckedAt: string | null;
  lastSucceededAt: string | null;
  lastFailedAt: string | null;
  lastError: string | null;
  runs: CleanupRunSummaryDto[];
}

export interface CleanupRunDetailDto extends CleanupRunSummaryDto {
  databaseBytesBefore: string;
  storageBytesBefore: string;
  databaseBytesAfter: string | null;
  storageBytesAfter: string | null;
  items: CleanupItemDto[];
}
