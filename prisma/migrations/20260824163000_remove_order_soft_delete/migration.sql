-- Purge legacy tombstones before removing the soft-delete representation.
-- Order children follow the hard-delete cascades introduced previously;
-- notification snapshots survive through their ON DELETE SET NULL relations.
DELETE FROM "orders" WHERE "deletedAt" IS NOT NULL;

ALTER TABLE "orders"
  DROP CONSTRAINT IF EXISTS "orders_deletedById_fkey";

DROP INDEX IF EXISTS "orders_deletedAt_idx";

ALTER TABLE "orders"
  DROP COLUMN IF EXISTS "deletedAt",
  DROP COLUMN IF EXISTS "deletedById";
