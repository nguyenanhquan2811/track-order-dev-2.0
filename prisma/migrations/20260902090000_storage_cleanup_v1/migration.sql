-- CreateEnum
CREATE TYPE "StorageCleanupTrigger" AS ENUM ('DATABASE', 'STORAGE', 'BOTH');
CREATE TYPE "StorageCleanupRunStatus" AS ENUM ('PENDING', 'PROCESSING', 'WAITING_STORAGE', 'COMPLETED', 'PARTIAL', 'FAILED');
CREATE TYPE "StorageCleanupItemStatus" AS ENUM ('PENDING', 'PROCESSING', 'WAITING_STORAGE', 'COMPLETED', 'SKIPPED', 'FAILED');

-- CreateTable
CREATE TABLE "storage_management_state" (
    "id" INTEGER NOT NULL,
    "databaseBytes" BIGINT NOT NULL DEFAULT 0,
    "storageBytes" BIGINT NOT NULL DEFAULT 0,
    "orderCount" INTEGER NOT NULL DEFAULT 0,
    "photoCount" INTEGER NOT NULL DEFAULT 0,
    "photoBytes" BIGINT NOT NULL DEFAULT 0,
    "eligibleOrderCount" INTEGER NOT NULL DEFAULT 0,
    "autoCleanupEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastCheckedAt" TIMESTAMP(3),
    "lastSucceededAt" TIMESTAMP(3),
    "lastFailedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "storage_management_state_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "storage_cleanup_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "runDate" DATE NOT NULL,
    "trigger" "StorageCleanupTrigger" NOT NULL,
    "status" "StorageCleanupRunStatus" NOT NULL DEFAULT 'PENDING',
    "databaseBytesBefore" BIGINT NOT NULL,
    "storageBytesBefore" BIGINT NOT NULL,
    "databaseBytesAfter" BIGINT,
    "storageBytesAfter" BIGINT,
    "requestedCount" INTEGER NOT NULL DEFAULT 0,
    "deletedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "photoCount" INTEGER NOT NULL DEFAULT 0,
    "fileCount" INTEGER NOT NULL DEFAULT 0,
    "estimatedBytes" BIGINT NOT NULL DEFAULT 0,
    "confirmedFreedBytes" BIGINT NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "storage_cleanup_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "storage_cleanup_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "runId" UUID NOT NULL,
    "orderIdSnapshot" INTEGER NOT NULL,
    "orderCodeSnapshot" TEXT NOT NULL,
    "orderStatusSnapshot" "OrderStatus" NOT NULL,
    "orderCreatedAt" TIMESTAMP(3) NOT NULL,
    "storageTargets" JSONB NOT NULL DEFAULT '[]',
    "photoCount" INTEGER NOT NULL DEFAULT 0,
    "fileCount" INTEGER NOT NULL DEFAULT 0,
    "estimatedBytes" BIGINT NOT NULL DEFAULT 0,
    "confirmedFreedBytes" BIGINT NOT NULL DEFAULT 0,
    "status" "StorageCleanupItemStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "databaseDeletedAt" TIMESTAMP(3),
    "storageCompletedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "storage_cleanup_items_pkey" PRIMARY KEY ("id")
);

-- Seed singleton without enabling destructive cleanup.
INSERT INTO "storage_management_state" ("id", "updatedAt") VALUES (1, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- CreateIndex
CREATE INDEX "orders_createdAt_id_idx" ON "orders"("createdAt", "id");
CREATE UNIQUE INDEX "storage_cleanup_runs_runDate_key" ON "storage_cleanup_runs"("runDate");
CREATE INDEX "storage_cleanup_runs_status_lockedAt_createdAt_idx" ON "storage_cleanup_runs"("status", "lockedAt", "createdAt");
CREATE UNIQUE INDEX "storage_cleanup_items_runId_orderIdSnapshot_key" ON "storage_cleanup_items"("runId", "orderIdSnapshot");
CREATE INDEX "storage_cleanup_items_status_nextAttemptAt_lockedAt_idx" ON "storage_cleanup_items"("status", "nextAttemptAt", "lockedAt");
CREATE INDEX "storage_cleanup_items_runId_status_idx" ON "storage_cleanup_items"("runId", "status");

-- AddForeignKey
ALTER TABLE "storage_cleanup_items" ADD CONSTRAINT "storage_cleanup_items_runId_fkey"
FOREIGN KEY ("runId") REFERENCES "storage_cleanup_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
