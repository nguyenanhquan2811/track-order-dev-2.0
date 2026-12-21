BEGIN;

-- 1. Expand stage & action CHECK constraints while keeping historical audit rows valid.
ALTER TABLE "order_production_cases"
  DROP CONSTRAINT IF EXISTS "order_production_cases_stage_check";
ALTER TABLE "order_production_cases"
  ADD CONSTRAINT "order_production_cases_stage_check" CHECK ("stage" IN (
    'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'SUPPLIER_ORDERED', 'PULLING',
    'WAREHOUSE_RECEIVED', 'STOCK_READY', 'CUTTING', 'CUT'
  ));

ALTER TABLE "order_production_events"
  DROP CONSTRAINT IF EXISTS "order_production_events_action_check",
  DROP CONSTRAINT IF EXISTS "order_production_events_from_stage_check",
  DROP CONSTRAINT IF EXISTS "order_production_events_to_stage_check";

ALTER TABLE "order_production_events"
  ADD CONSTRAINT "order_production_events_action_check" CHECK ("action" IN (
    'CREATE_CUT_ORDER', 'CONFIRM_SUPPLIER_ORDER', 'START_PULLING',
    'CONFIRM_WAREHOUSE_RECEIPT', 'CONFIRM_STOCK_READY',
    'START_CUTTING', 'FINISH_CUTTING', 'MARK_NO_STOCK', 'CLOSE_CASE'
  )),
  ADD CONSTRAINT "order_production_events_from_stage_check" CHECK (
    "fromStage" IS NULL OR "fromStage" IN (
      'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'SUPPLIER_ORDERED', 'PULLING',
      'WAREHOUSE_RECEIVED', 'STOCK_READY', 'CUTTING', 'CUT'
    )
  ),
  ADD CONSTRAINT "order_production_events_to_stage_check" CHECK (
    "toStage" IS NULL OR "toStage" IN (
      'AWAITING_CUT_ORDER', 'CUT_ORDER_CREATED', 'SUPPLIER_ORDERED', 'PULLING',
      'WAREHOUSE_RECEIVED', 'STOCK_READY', 'CUTTING', 'CUT'
    )
  );

-- 2. Add permission for confirming STOCK_READY after warehouse receipt.
INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('production:confirm_stock_ready', 'Xác nhận đã có hàng sau nhập kho', 'production')
ON CONFLICT ("code") DO NOTHING;

WITH target_roles AS (
  SELECT DISTINCT r."id"
  FROM "roles" r
  LEFT JOIN "role_permissions" rp ON rp."roleId" = r."id"
  LEFT JOIN "permissions" p ON p."id" = rp."permissionId"
  WHERE r."slug" IN ('coordinator', 'admin')
     OR p."code" IN ('production:start_cutting', 'production:finish_cutting')
), inserted AS (
  INSERT INTO "role_permissions" ("roleId", "permissionId")
  SELECT tr."id", p."id"
  FROM target_roles tr
  JOIN "permissions" p ON p."code" = 'production:confirm_stock_ready'
  ON CONFLICT ("roleId", "permissionId") DO NOTHING
  RETURNING "roleId"
)
UPDATE "users" AS u
SET "authorizationVersion" = u."authorizationVersion" + 1,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE u."roleId" IN (SELECT "roleId" FROM inserted);

-- 3. Seed default notification rules for official production-branch order statuses.
INSERT INTO "notification_rules" ("eventCode", "enabled", "excludeActor", "updatedAt")
VALUES
  ('order.status.no_stock', true, true, CURRENT_TIMESTAMP),
  ('order.production.cut_order_created', true, true, CURRENT_TIMESTAMP),
  ('order.status.supplier_ordered', true, true, CURRENT_TIMESTAMP),
  ('order.status.pulling', true, true, CURRENT_TIMESTAMP),
  ('order.status.warehouse_received', true, true, CURRENT_TIMESTAMP),
  ('order.status.stock_ready', true, true, CURRENT_TIMESTAMP)
ON CONFLICT ("eventCode") DO NOTHING;

INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT rules."id", permissions."id"
FROM (VALUES
  ('order.status.no_stock', 'order:view:detail'),
  ('order.production.cut_order_created', 'production:confirm_supplier_order'),
  ('order.status.supplier_ordered', 'order:view:detail'),
  ('order.status.supplier_ordered', 'production:upload_receipt'),
  ('order.status.pulling', 'production:upload_receipt'),
  ('order.status.pulling', 'production:confirm_warehouse_receipt'),
  ('order.status.pulling', 'order:view:detail'),
  ('order.status.warehouse_received', 'production:confirm_stock_ready'),
  ('order.status.warehouse_received', 'order:view:detail'),
  ('order.status.stock_ready', 'order:update:status'),
  ('order.status.stock_ready', 'order:view:detail')
) AS defaults("eventCode", "permissionCode")
JOIN "notification_rules" AS rules ON rules."eventCode" = defaults."eventCode"
JOIN "permissions" AS permissions ON permissions."code" = defaults."permissionCode"
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;

-- 4. Backfill existing active production cases into official OrderStatus values
-- and close legacy CUTTING/CUT cases whose orders already entered main preparation/delivery.
UPDATE "orders" AS o
SET "orderStatus" = c."stage"::"OrderStatus",
    "updatedAt" = CURRENT_TIMESTAMP
FROM "order_production_cases" AS c
WHERE c."orderId" = o."id"
  AND c."closedAt" IS NULL
  AND o."orderStatus" = 'NO_STOCK'
  AND c."stage" IN ('CUT_ORDER_CREATED', 'SUPPLIER_ORDERED', 'PULLING', 'WAREHOUSE_RECEIVED');

UPDATE "order_production_cases" AS c
SET "closedAt" = CURRENT_TIMESTAMP,
    "updatedAt" = CURRENT_TIMESTAMP
FROM "orders" AS o
WHERE c."orderId" = o."id"
  AND c."closedAt" IS NULL
  AND (
    c."stage" IN ('CUTTING', 'CUT')
    OR o."orderStatus" IN ('DELIVERED', 'CANCELLED')
  );

-- 5. Allow production roles (production:view) and detail viewers (order:view:detail)
-- to subscribe to the global order_refresh realtime broadcast channel.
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
