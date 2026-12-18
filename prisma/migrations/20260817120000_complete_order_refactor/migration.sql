-- Order aggregate concurrency, lifecycle timestamps, and soft delete.
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedById" INTEGER;

UPDATE "orders" AS orders
SET "deliveredAt" = COALESCE(
  (
    SELECT MIN(logs."createdAt")
    FROM "order_status_logs" AS logs
    WHERE logs."orderId" = orders."id" AND logs."toStatus" = 'DELIVERED'
  ),
  orders."updatedAt"
)
WHERE orders."orderStatus" = 'DELIVERED' AND orders."deliveredAt" IS NULL;

CREATE INDEX IF NOT EXISTS "orders_deletedAt_idx" ON "orders"("deletedAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_deletedById_fkey'
  ) THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_deletedById_fkey"
      FOREIGN KEY ("deletedById") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Keep status history if an order is physically removed in a future retention job.
ALTER TABLE "order_status_logs" ALTER COLUMN "orderId" DROP NOT NULL;
ALTER TABLE "order_status_logs" DROP CONSTRAINT IF EXISTS "order_status_logs_orderId_fkey";
ALTER TABLE "order_status_logs"
  ADD CONSTRAINT "order_status_logs_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Direct-upload finalization is idempotent by storage object key.
DELETE FROM "delivery_photos" AS duplicate
USING "delivery_photos" AS retained
WHERE duplicate."filePath" = retained."filePath" AND duplicate."id" > retained."id";
CREATE UNIQUE INDEX IF NOT EXISTS "delivery_photos_filePath_key"
  ON "delivery_photos"("filePath");

CREATE TABLE IF NOT EXISTS "mutation_idempotency" (
  "id" SERIAL NOT NULL,
  "mutationId" TEXT NOT NULL,
  "resultHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "mutation_idempotency_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "mutation_idempotency_mutationId_key"
  ON "mutation_idempotency"("mutationId");
CREATE INDEX IF NOT EXISTS "mutation_idempotency_expiresAt_idx"
  ON "mutation_idempotency"("expiresAt");

-- Opaque, independently revocable public tracking links.
CREATE TABLE IF NOT EXISTS "tracking_tokens" (
  "id" SERIAL NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "orderId" INTEGER NOT NULL,
  "createdById" INTEGER,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "scopes" JSONB NOT NULL DEFAULT '["order:status","order:delivery","order:photos"]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tracking_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "tracking_tokens_tokenHash_key"
  ON "tracking_tokens"("tokenHash");
CREATE INDEX IF NOT EXISTS "tracking_tokens_orderId_idx" ON "tracking_tokens"("orderId");
CREATE INDEX IF NOT EXISTS "tracking_tokens_expiresAt_idx" ON "tracking_tokens"("expiresAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tracking_tokens_orderId_fkey'
  ) THEN
    ALTER TABLE "tracking_tokens"
      ADD CONSTRAINT "tracking_tokens_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "orders"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tracking_tokens_createdById_fkey'
  ) THEN
    ALTER TABLE "tracking_tokens"
      ADD CONSTRAINT "tracking_tokens_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Split broad permissions into the two independent capabilities used by policies.
INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('order:view:entire', 'Xem toàn bộ đơn hàng hệ thống', 'order'),
  ('order:update:basic', 'Cập nhật thông tin cơ bản đơn hàng', 'order')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT roles."id", permissions."id"
FROM "roles" AS roles
CROSS JOIN "permissions" AS permissions
WHERE roles."slug" IN ('admin', 'coordinator', 'accountant')
  AND permissions."code" = 'order:view:entire'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Shared rate-limit buckets keep enforcement correct across application instances.
CREATE TABLE IF NOT EXISTS "rate_limit_buckets" (
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL,
  "resetAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
);
CREATE INDEX IF NOT EXISTS "rate_limit_buckets_resetAt_idx" ON "rate_limit_buckets"("resetAt");

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT roles."id", permissions."id"
FROM "roles" AS roles
CROSS JOIN "permissions" AS permissions
WHERE roles."slug" IN ('admin', 'coordinator')
  AND permissions."code" = 'order:update:basic'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
