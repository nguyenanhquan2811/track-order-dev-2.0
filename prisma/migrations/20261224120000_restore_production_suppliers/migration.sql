-- Restore production_suppliers and order_production_cases.supplierId for the
-- combined START_PULLING ("Xác nhận đã đặt NCC & chuyển Đang kéo") workflow.
-- Does not restore SUPPLIER_ORDERED, CONFIRM_SUPPLIER_ORDER, or order_production_events.

CREATE TABLE IF NOT EXISTS "production_suppliers" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "production_suppliers_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "order_production_cases"
  ADD COLUMN IF NOT EXISTS "supplierId" TEXT;

CREATE INDEX IF NOT EXISTS "order_production_cases_supplierId_idx"
  ON "order_production_cases"("supplierId");

DO $supplier_fk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_production_cases_supplierId_fkey') THEN
    ALTER TABLE "order_production_cases"
      ADD CONSTRAINT "order_production_cases_supplierId_fkey"
      FOREIGN KEY ("supplierId") REFERENCES "production_suppliers"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$supplier_fk$;

-- Server-only table matching the production Data API boundary.
ALTER TABLE "production_suppliers" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "production_suppliers" FROM PUBLIC;

DO $revoke_supplier_client_roles$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "production_suppliers" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "production_suppliers" FROM authenticated';
  END IF;
END
$revoke_supplier_client_roles$;

BEGIN;

INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('production:view_suppliers', 'Xem và tìm kiếm nhà cung cấp sản xuất', 'production'),
  ('production:create_supplier', 'Tạo nhà cung cấp sản xuất', 'production')
ON CONFLICT ("code") DO NOTHING;

WITH grant_matrix (slug, code) AS (
  VALUES
    ('procurement', 'production:view_suppliers'),
    ('procurement', 'production:create_supplier'),
    ('admin', 'production:view_suppliers'),
    ('admin', 'production:create_supplier')
), inserted AS (
  INSERT INTO "role_permissions" ("roleId", "permissionId")
  SELECT r."id", p."id"
  FROM grant_matrix AS g
  JOIN "roles" AS r ON r."slug" = g.slug
  JOIN "permissions" AS p ON p."code" = g.code
  ON CONFLICT ("roleId", "permissionId") DO NOTHING
  RETURNING "roleId"
)
UPDATE "users" AS u
SET "authorizationVersion" = u."authorizationVersion" + 1,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE u."roleId" IN (SELECT "roleId" FROM inserted);

COMMIT;
