-- Delivery users need order:update:delivery to receive order.created while the
-- order is still unassigned. Preserve every existing admin-configured rule
-- permission and add only the missing default permission idempotently.
INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT rules."id", permissions."id"
FROM "notification_rules" AS rules
JOIN "permissions" AS permissions
  ON permissions."code" = 'order:update:delivery'
WHERE rules."eventCode" = 'order.created'
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;
