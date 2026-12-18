BEGIN;

INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('production:dashboard:view', 'Xem tổng quan sản xuất theo phạm vi được phép', 'production')
ON CONFLICT ("code") DO NOTHING;

-- Only the two production teams receive the new grant by default.
-- RETURNING ensures replay does not bump authorizationVersion.
WITH grant_matrix (slug, code) AS (
  VALUES
    ('warehouse', 'production:dashboard:view'),
    ('procurement', 'production:dashboard:view')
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
