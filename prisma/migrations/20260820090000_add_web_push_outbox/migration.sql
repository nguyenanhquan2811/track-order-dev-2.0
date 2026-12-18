-- CreateEnum
CREATE TYPE "PushDeliveryStatus" AS ENUM (
    'PENDING',
    'PROCESSING',
    'RETRY',
    'SENT',
    'DEAD',
    'CANCELLED'
);

-- CreateTable
CREATE TABLE "push_subscriptions" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "deviceId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "authKey" TEXT NOT NULL,
    "expirationTime" TIMESTAMP(3),
    "deviceLabel" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_deliveries" (
    "id" SERIAL NOT NULL,
    "notificationId" INTEGER NOT NULL,
    "subscriptionId" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "tag" TEXT NOT NULL,
    "status" "PushDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "push_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_worker_state" (
    "id" INTEGER NOT NULL,
    "lastCronAttemptAt" TIMESTAMP(3),
    "lastCronSuccessAt" TIMESTAMP(3),
    "lastImmediateAttemptAt" TIMESTAMP(3),
    "lastImmediateSuccessAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastClaimed" INTEGER NOT NULL DEFAULT 0,
    "lastSent" INTEGER NOT NULL DEFAULT 0,
    "lastRetried" INTEGER NOT NULL DEFAULT 0,
    "lastDead" INTEGER NOT NULL DEFAULT 0,
    "lastCancelled" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "push_worker_state_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_userId_active_idx" ON "push_subscriptions"("userId", "active");
CREATE INDEX "push_subscriptions_deviceId_idx" ON "push_subscriptions"("deviceId");
CREATE UNIQUE INDEX "push_deliveries_notificationId_subscriptionId_key" ON "push_deliveries"("notificationId", "subscriptionId");
CREATE INDEX "push_deliveries_status_nextAttemptAt_idx" ON "push_deliveries"("status", "nextAttemptAt");
CREATE INDEX "push_deliveries_subscriptionId_tag_status_idx" ON "push_deliveries"("subscriptionId", "tag", "status");

-- AddForeignKey
ALTER TABLE "push_subscriptions"
  ADD CONSTRAINT "push_subscriptions_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "push_deliveries"
  ADD CONSTRAINT "push_deliveries_notificationId_fkey"
  FOREIGN KEY ("notificationId") REFERENCES "user_notifications"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "push_deliveries"
  ADD CONSTRAINT "push_deliveries_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "push_subscriptions"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed singleton worker state. No notification or subscription data is backfilled.
INSERT INTO "push_worker_state" ("id", "updatedAt")
VALUES (1, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- These tables are server-only. RLS/revoke blocks accidental access through
-- Supabase Data API; Prisma still uses the direct Postgres connection.
ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "push_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "push_worker_state" ENABLE ROW LEVEL SECURITY;

DO $revoke_data_api$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "push_subscriptions", "push_deliveries", "push_worker_state" FROM anon';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "push_subscriptions", "push_deliveries", "push_worker_state" FROM authenticated';
  END IF;
END
$revoke_data_api$;

-- Smoke-check the same direct Postgres role Prisma migrations use after RLS and
-- Data API revokes. A permission/RLS mismatch makes the migration fail here.
DO $prisma_direct_role_smoke$
DECLARE
  worker_state_id INTEGER;
BEGIN
  SELECT "id" INTO STRICT worker_state_id
  FROM "push_worker_state"
  WHERE "id" = 1;

  UPDATE "push_worker_state"
  SET "updatedAt" = "updatedAt"
  WHERE "id" = worker_state_id;
END
$prisma_direct_role_smoke$;
