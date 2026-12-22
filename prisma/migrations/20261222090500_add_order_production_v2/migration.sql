BEGIN;

-- 1. Production tracking cases & events (V2: parallel CUTTING / PULLING branches, no suppliers or separate receipt table).
CREATE TABLE IF NOT EXISTS "order_production_cases" (
  "id" TEXT NOT NULL,
  "orderId" INTEGER NOT NULL,
  "cycle" INTEGER NOT NULL,
  "stage" TEXT NOT NULL,
  "nextTrack" TEXT,
  "version" INTEGER NOT NULL DEFAULT 0,
  "closedAt" TIMESTAMP(3),
  "cutOrderText" TEXT,
  "requestedSlaText" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "order_production_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_production_cases_identity_check" CHECK (
    "id" COLLATE "C" ~ '^c[0-9a-z]{24,29}$' AND "cycle" > 0
  ),
  CONSTRAINT "order_production_cases_stage_check" CHECK ("stage" IN (
    'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'CUTTING', 'PULLING', 'STOCK_READY'
  )),
  CONSTRAINT "order_production_cases_next_track_check" CHECK (
    "nextTrack" IS NULL OR "nextTrack" IN ('CUTTING', 'PULLING')
  )
);

CREATE TABLE IF NOT EXISTS "order_production_events" (
  "id" TEXT NOT NULL,
  "caseId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "actorId" INTEGER,
  "action" TEXT NOT NULL,
  "fromStage" TEXT,
  "toStage" TEXT,
  "fromTrack" TEXT,
  "toTrack" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_production_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_production_events_action_check" CHECK ("action" IN (
    'MARK_NO_STOCK',
    'CREATE_CUT_ORDER',
    'START_CUTTING',
    'FINISH_CUTTING',
    'START_PULLING',
    'CONFIRM_WAREHOUSE_RECEIPT',
    'SWITCH_TRACK',
    'CLOSE_CASE'
  )),
  CONSTRAINT "order_production_events_from_stage_check" CHECK (
    "fromStage" IS NULL OR "fromStage" IN (
      'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'CUTTING', 'PULLING', 'STOCK_READY'
    )
  ),
  CONSTRAINT "order_production_events_to_stage_check" CHECK (
    "toStage" IS NULL OR "toStage" IN (
      'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'CUTTING', 'PULLING', 'STOCK_READY'
    )
  ),
  CONSTRAINT "order_production_events_from_track_check" CHECK (
    "fromTrack" IS NULL OR "fromTrack" IN ('CUTTING', 'PULLING')
  ),
  CONSTRAINT "order_production_events_to_track_check" CHECK (
    "toTrack" IS NULL OR "toTrack" IN ('CUTTING', 'PULLING')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "order_production_cases_orderId_cycle_key"
  ON "order_production_cases"("orderId", "cycle");
CREATE UNIQUE INDEX IF NOT EXISTS "order_production_cases_one_active_per_order_key"
  ON "order_production_cases"("orderId") WHERE "closedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "order_production_cases_active_stage_track_idx"
  ON "order_production_cases"("stage", "nextTrack") WHERE "closedAt" IS NULL;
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

-- Server-only tables: no client role access and no public RLS policy.
ALTER TABLE "order_production_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_production_events" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "order_production_cases", "order_production_events" FROM PUBLIC;

DO $revoke_production_client_roles$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "order_production_cases", "order_production_events" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "order_production_cases", "order_production_events" FROM authenticated';
  END IF;
END
$revoke_production_client_roles$;

-- 2. Production permissions & built-in roles.
INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('production:view', 'Xem hồ sơ sản xuất', 'production'),
  ('production:dashboard:view', 'Xem tổng quan sản xuất theo phạm vi được phép', 'production'),
  ('production:mark_no_stock', 'Đánh dấu đơn thiếu hàng', 'production'),
  ('production:create_cut_order', 'Lập lệnh cắt và đổi hướng Đang cắt / Đang kéo', 'production'),
  ('production:start_cutting', 'Xác nhận bắt đầu cắt', 'production'),
  ('production:finish_cutting', 'Xác nhận đã cắt xong (Đã có hàng)', 'production'),
  ('production:start_pulling', 'Xác nhận đã đặt NCC và chuyển đang kéo', 'production'),
  ('production:upload_receipt', 'Tải ảnh chụp xác nhận nhập kho', 'production'),
  ('production:confirm_warehouse_receipt', 'Xác nhận nhập kho (Đã có hàng)', 'production')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "roles" ("slug", "name", "description", "updatedAt") VALUES
  ('procurement', 'Thu Mua', 'Xác nhận đã đặt nhà cung cấp và chuyển đang kéo', CURRENT_TIMESTAMP),
  ('warehouse', 'Kho', 'Chụp ảnh xác nhận nhập kho và chuyển đã có hàng', CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- Full order read access for procurement and warehouse so both use the normal order detail page.
WITH grant_matrix (slug, code) AS (
  VALUES
    ('sales', 'production:view'),
    ('sales', 'production:create_cut_order'),
    ('coordinator', 'production:view'),
    ('coordinator', 'production:mark_no_stock'),
    ('coordinator', 'production:start_cutting'),
    ('coordinator', 'production:finish_cutting'),
    ('procurement', 'order:view'),
    ('procurement', 'order:view:entire'),
    ('procurement', 'order:view:detail'),
    ('procurement', 'production:view'),
    ('procurement', 'production:dashboard:view'),
    ('procurement', 'production:start_pulling'),
    ('warehouse', 'order:view'),
    ('warehouse', 'order:view:entire'),
    ('warehouse', 'order:view:detail'),
    ('warehouse', 'production:view'),
    ('warehouse', 'production:dashboard:view'),
    ('warehouse', 'production:upload_receipt'),
    ('warehouse', 'production:confirm_warehouse_receipt'),
    ('admin', 'production:view'),
    ('admin', 'production:mark_no_stock'),
    ('admin', 'production:create_cut_order'),
    ('admin', 'production:start_cutting'),
    ('admin', 'production:finish_cutting'),
    ('admin', 'production:start_pulling'),
    ('admin', 'production:upload_receipt'),
    ('admin', 'production:confirm_warehouse_receipt')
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

-- 3. Default notification rules for V2 production branch.
INSERT INTO "notification_rules" ("eventCode", "enabled", "excludeActor", "updatedAt")
VALUES
  ('order.status.no_stock', true, true, CURRENT_TIMESTAMP),
  ('order.production.cut_order_created', true, true, CURRENT_TIMESTAMP),
  ('order.production.cut_order_cutting', true, true, CURRENT_TIMESTAMP),
  ('order.status.cutting', true, true, CURRENT_TIMESTAMP),
  ('order.status.pulling', true, true, CURRENT_TIMESTAMP),
  ('order.status.stock_ready', true, true, CURRENT_TIMESTAMP)
ON CONFLICT ("eventCode") DO NOTHING;

INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT rules."id", permissions."id"
FROM (VALUES
  ('order.status.no_stock', 'order:view:detail'),
  ('order.production.cut_order_created', 'production:start_pulling'),
  ('order.production.cut_order_cutting', 'production:start_cutting'),
  ('order.status.cutting', 'production:finish_cutting'),
  ('order.status.cutting', 'order:view:detail'),
  ('order.status.pulling', 'production:upload_receipt'),
  ('order.status.pulling', 'production:confirm_warehouse_receipt'),
  ('order.status.pulling', 'order:view:detail'),
  ('order.status.stock_ready', 'order:update:status'),
  ('order.status.stock_ready', 'order:view:detail'),
  ('order.status.cancelled', 'production:view')
) AS defaults("eventCode", "permissionCode")
JOIN "notification_rules" AS rules ON rules."eventCode" = defaults."eventCode"
JOIN "permissions" AS permissions ON permissions."code" = defaults."permissionCode"
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;

-- 4. Allow production roles and detail viewers to subscribe to the global order_refresh channel.
DO $realtime_policy$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'realtime' AND tablename = 'messages'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS "receive authorized application broadcasts" ON realtime.messages';
    EXECUTE $policy$
      CREATE POLICY "receive authorized application broadcasts"
      ON realtime.messages
      FOR SELECT
      TO authenticated
      USING (
        public.is_realtime_session_current(
          auth.jwt() ->> 'sub',
          auth.jwt() ->> 'session_version',
          auth.jwt() ->> 'authorization_version'
        )
        AND (
          realtime.topic() = (
            'user_notif_' || COALESCE(auth.jwt() ->> 'channel_token', '')
          )
          OR (
            COALESCE(auth.jwt() -> 'permissions', '[]'::jsonb) ?| ARRAY['order:view', 'order:view:detail', 'production:view']
            AND realtime.topic() = (
              'order_refresh_' || COALESCE(auth.jwt() ->> 'global_channel_token', '')
            )
          )
        )
      )
    $policy$;
  END IF;
END
$realtime_policy$;

COMMIT;
