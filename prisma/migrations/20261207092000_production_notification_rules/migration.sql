-- Requires the production grant catalog from 20261207091000.
-- Keep preexisting enabled/excludeActor choices and permission requirements.
-- The two appended permission hints surface personal preferences; business
-- eligibility is checked independently on the server for every event.
INSERT INTO "notification_rules" ("eventCode", "enabled", "excludeActor", "updatedAt")
VALUES
  ('order.status.no_stock', true, true, CURRENT_TIMESTAMP),
  ('order.production.cut_order_created', true, true, CURRENT_TIMESTAMP)
ON CONFLICT ("eventCode") DO NOTHING;

INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT rules."id", permissions."id"
FROM (VALUES
  ('order.status.no_stock', 'order:view:detail'),
  ('order.production.cut_order_created', 'production:confirm_supplier_order')
) AS defaults("eventCode", "permissionCode")
JOIN "notification_rules" AS rules ON rules."eventCode" = defaults."eventCode"
JOIN "permissions" AS permissions ON permissions."code" = defaults."permissionCode"
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;
