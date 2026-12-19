BEGIN;

INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('order:cancel', 'Hủy đơn hàng trong phạm vi được phép', 'order'),
  ('order:reopen', 'Mở lại đơn đã hủy trong phạm vi được phép', 'order')
ON CONFLICT ("code") DO NOTHING;

-- Grant the new actions only to built-in Admin and Coordinator; preserve existing grants.
WITH inserted AS (
  INSERT INTO "role_permissions" ("roleId", "permissionId")
  SELECT r."id", p."id"
  FROM "roles" AS r CROSS JOIN "permissions" AS p
  WHERE r."slug" IN ('admin', 'coordinator')
    AND p."code" IN ('order:cancel', 'order:reopen')
  ON CONFLICT ("roleId", "permissionId") DO NOTHING
  RETURNING "roleId"
)
UPDATE "users" AS u
SET "authorizationVersion" = u."authorizationVersion" + 1,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE u."roleId" IN (SELECT "roleId" FROM inserted);

COMMIT;