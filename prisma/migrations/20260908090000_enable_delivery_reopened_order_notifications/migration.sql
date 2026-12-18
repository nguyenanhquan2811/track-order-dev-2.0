-- Apply the new reopened-order default only to system-managed rules. Rules that
-- an admin has edited keep both their enabled state and permission selection.
INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT rules."id", permissions."id"
FROM "notification_rules" AS rules
JOIN "permissions" AS permissions
  ON permissions."code" = 'order:update:delivery'
WHERE rules."eventCode" = 'order.status.created'
  AND rules."updatedById" IS NULL
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;

UPDATE "notification_rules"
SET "enabled" = true,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "eventCode" = 'order.status.created'
  AND "updatedById" IS NULL;
