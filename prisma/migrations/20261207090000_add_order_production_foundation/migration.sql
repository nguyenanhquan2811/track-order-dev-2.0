-- Additive production-tracking foundation. No existing orders are backfilled,
-- and no production case is created until a workflow explicitly opens one.
CREATE TABLE IF NOT EXISTS "production_suppliers" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "production_suppliers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "order_production_cases" (
  "id" TEXT NOT NULL,
  "orderId" INTEGER NOT NULL,
  "cycle" INTEGER NOT NULL,
  "stage" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 0,
  "closedAt" TIMESTAMP(3),
  "cutOrderText" TEXT,
  "requestedSlaText" TEXT,
  "supplierId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "order_production_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_production_cases_stage_check" CHECK ("stage" IN (
    'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'SUPPLIER_ORDERED', 'PULLING',
    'WAREHOUSE_RECEIVED', 'CUTTING', 'CUT'
  ))
);

CREATE TABLE IF NOT EXISTS "order_production_events" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "actorId" INTEGER,
  "action" TEXT NOT NULL,
  "fromStage" TEXT,
  "toStage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_production_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_production_events_action_check" CHECK ("action" IN (
    'CREATE_CUT_ORDER', 'CONFIRM_SUPPLIER_ORDER', 'START_PULLING',
    'CONFIRM_WAREHOUSE_RECEIPT', 'START_CUTTING', 'FINISH_CUTTING',
    'MARK_NO_STOCK', 'CLOSE_CASE'
  )),
  CONSTRAINT "order_production_events_from_stage_check" CHECK (
    "fromStage" IS NULL OR "fromStage" IN (
      'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'SUPPLIER_ORDERED', 'PULLING',
      'WAREHOUSE_RECEIVED', 'CUTTING', 'CUT'
    )
  ),
  CONSTRAINT "order_production_events_to_stage_check" CHECK (
    "toStage" IS NULL OR "toStage" IN (
      'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'SUPPLIER_ORDERED', 'PULLING',
      'WAREHOUSE_RECEIVED', 'CUTTING', 'CUT'
    )
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "order_production_cases_orderId_cycle_key"
  ON "order_production_cases"("orderId", "cycle");
CREATE UNIQUE INDEX IF NOT EXISTS "order_production_cases_one_active_per_order_key"
  ON "order_production_cases"("orderId") WHERE "closedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "order_production_cases_supplierId_idx"
  ON "order_production_cases"("supplierId");
CREATE UNIQUE INDEX IF NOT EXISTS "order_production_events_caseId_version_key"
  ON "order_production_events"("caseId", "version");
CREATE INDEX IF NOT EXISTS "order_production_events_actorId_idx"
  ON "order_production_events"("actorId");

DO $production_foreign_keys$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_production_cases_orderId_fkey') THEN
    ALTER TABLE "order_production_cases"
      ADD CONSTRAINT "order_production_cases_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "orders"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_production_cases_supplierId_fkey') THEN
    ALTER TABLE "order_production_cases"
      ADD CONSTRAINT "order_production_cases_supplierId_fkey"
      FOREIGN KEY ("supplierId") REFERENCES "production_suppliers"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_production_events_caseId_fkey') THEN
    ALTER TABLE "order_production_events"
      ADD CONSTRAINT "order_production_events_caseId_fkey"
      FOREIGN KEY ("caseId") REFERENCES "order_production_cases"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_production_events_actorId_fkey') THEN
    ALTER TABLE "order_production_events"
      ADD CONSTRAINT "order_production_events_actorId_fkey"
      FOREIGN KEY ("actorId") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$production_foreign_keys$;

-- Server-only tables. Match the push outbox Data API boundary: no client roles
-- receive table access and no public RLS policy is created.
ALTER TABLE "production_suppliers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_production_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_production_events" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "production_suppliers", "order_production_cases", "order_production_events" FROM PUBLIC;

DO $revoke_production_client_roles$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "production_suppliers", "order_production_cases", "order_production_events" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "production_suppliers", "order_production_cases", "order_production_events" FROM authenticated';
  END IF;
END
$revoke_production_client_roles$;
