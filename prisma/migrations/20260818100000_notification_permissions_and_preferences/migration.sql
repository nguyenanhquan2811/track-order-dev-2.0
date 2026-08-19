-- Một notification rule có thể chấp nhận nhiều permission theo logic OR.
CREATE TABLE "notification_rule_permissions" (
    "notificationRuleId" INTEGER NOT NULL,
    "permissionId" INTEGER NOT NULL,

    CONSTRAINT "notification_rule_permissions_pkey"
      PRIMARY KEY ("notificationRuleId", "permissionId")
);

-- Bảo toàn cấu hình cũ: mỗi requiredPermissionId trở thành permission đầu tiên của rule.
INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT "id", "requiredPermissionId"
FROM "notification_rules"
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;

CREATE INDEX "notification_rule_permissions_permissionId_idx"
  ON "notification_rule_permissions"("permissionId");

ALTER TABLE "notification_rule_permissions"
  ADD CONSTRAINT "notification_rule_permissions_notificationRuleId_fkey"
  FOREIGN KEY ("notificationRuleId") REFERENCES "notification_rules"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_rule_permissions"
  ADD CONSTRAINT "notification_rule_permissions_permissionId_fkey"
  FOREIGN KEY ("permissionId") REFERENCES "permissions"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX IF EXISTS "notification_rules_requiredPermissionId_idx";
ALTER TABLE "notification_rules"
  DROP CONSTRAINT IF EXISTS "notification_rules_requiredPermissionId_fkey";
ALTER TABLE "notification_rules"
  DROP COLUMN "requiredPermissionId";

-- User chỉ lưu preference khi chủ động bật/tắt một event được phép nhận.
CREATE TABLE "user_notification_preferences" (
    "userId" INTEGER NOT NULL,
    "eventCode" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_notification_preferences_pkey"
      PRIMARY KEY ("userId", "eventCode")
);

CREATE INDEX "user_notification_preferences_eventCode_idx"
  ON "user_notification_preferences"("eventCode");

ALTER TABLE "user_notification_preferences"
  ADD CONSTRAINT "user_notification_preferences_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
