-- Một event không còn phân nhánh theo audience; giữ rule có ID nhỏ nhất làm policy của event.
WITH "mergedRules" AS (
    SELECT
        "eventCode",
        MIN("id") AS "keptRuleId",
        BOOL_OR("enabled") AS "enabled",
        BOOL_AND("excludeActor") AS "excludeActor"
    FROM "notification_rules"
    GROUP BY "eventCode"
)
UPDATE "notification_rules" AS "rule"
SET
    "enabled" = "mergedRules"."enabled",
    "excludeActor" = "mergedRules"."excludeActor",
    "updatedAt" = CURRENT_TIMESTAMP
FROM "mergedRules"
WHERE "rule"."id" = "mergedRules"."keptRuleId";

-- Hợp nhất tập permission của các rule cũ để policy mới vẫn áp dụng logic OR.
INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT
    "mergedRules"."keptRuleId",
    "requirements"."permissionId"
FROM "notification_rule_permissions" AS "requirements"
INNER JOIN "notification_rules" AS "rule"
    ON "rule"."id" = "requirements"."notificationRuleId"
INNER JOIN (
    SELECT "eventCode", MIN("id") AS "keptRuleId"
    FROM "notification_rules"
    GROUP BY "eventCode"
) AS "mergedRules"
    ON "mergedRules"."eventCode" = "rule"."eventCode"
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;

-- Xóa các rule trùng event sau khi permission của chúng đã được chuyển sang policy giữ lại.
DELETE FROM "notification_rules" AS "rule"
USING (
    SELECT "eventCode", MIN("id") AS "keptRuleId"
    FROM "notification_rules"
    GROUP BY "eventCode"
) AS "mergedRules"
WHERE "rule"."eventCode" = "mergedRules"."eventCode"
  AND "rule"."id" <> "mergedRules"."keptRuleId";

-- Bỏ unique key và audience cũ, rồi bảo đảm mỗi event chỉ còn một policy.
DROP INDEX IF EXISTS "notification_rules_eventCode_audienceType_key";
ALTER TABLE "notification_rules" DROP COLUMN "audienceType";
CREATE UNIQUE INDEX "notification_rules_eventCode_key" ON "notification_rules"("eventCode");
DROP TYPE "NotificationAudienceType";
