BEGIN;

-- 1. Optional parent link on orders for KN replacement child orders.
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "parentOrderId" INTEGER;

CREATE INDEX IF NOT EXISTS "orders_parentOrderId_idx" ON "orders"("parentOrderId");

DO $order_hierarchy_fk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_parentOrderId_fkey') THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_parentOrderId_fkey"
      FOREIGN KEY ("parentOrderId") REFERENCES "orders"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$order_hierarchy_fk$;

-- 2. Complaint tables.
CREATE TABLE IF NOT EXISTS "order_complaints" (
  "id" SERIAL NOT NULL,
  "orderId" INTEGER NOT NULL,
  "sequence" INTEGER NOT NULL,
  "code" TEXT NOT NULL,
  "status" "OrderComplaintStatus" NOT NULL DEFAULT 'CREATED',
  "verdict" "OrderComplaintVerdict",
  "issueType" "OrderComplaintIssueType",
  "resolution" "OrderComplaintResolution",
  "note" TEXT NOT NULL,
  "resolutionNote" TEXT,
  "cancellationReason" TEXT,
  "cancelledById" INTEGER,
  "cancelledAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "replacementOrderId" INTEGER,
  "createdById" INTEGER NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "order_complaints_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_complaints_sequence_check" CHECK ("sequence" > 0)
);

CREATE TABLE IF NOT EXISTS "order_complaint_logs" (
  "id" SERIAL NOT NULL,
  "complaintId" INTEGER NOT NULL,
  "action" "OrderComplaintLogAction" NOT NULL,
  "fromStatus" "OrderComplaintStatus",
  "toStatus" "OrderComplaintStatus",
  "fromResolution" "OrderComplaintResolution",
  "toResolution" "OrderComplaintResolution",
  "note" TEXT,
  "metadata" JSONB,
  "actorId" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_complaint_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "order_complaint_photos" (
  "id" SERIAL NOT NULL,
  "complaintId" INTEGER NOT NULL,
  "filePath" TEXT NOT NULL,
  "fileSize" INTEGER NOT NULL,
  "thumbnailPath" TEXT,
  "thumbnailSize" INTEGER,
  "mimeType" TEXT NOT NULL,
  "uploadedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_complaint_photos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "order_complaints_orderId_sequence_key"
  ON "order_complaints"("orderId", "sequence");
CREATE UNIQUE INDEX IF NOT EXISTS "order_complaints_orderId_code_key"
  ON "order_complaints"("orderId", "code");
CREATE UNIQUE INDEX IF NOT EXISTS "order_complaints_replacementOrderId_key"
  ON "order_complaints"("replacementOrderId");
CREATE INDEX IF NOT EXISTS "order_complaints_orderId_createdAt_idx"
  ON "order_complaints"("orderId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "order_complaints_status_updatedAt_idx"
  ON "order_complaints"("status", "updatedAt" DESC);
CREATE INDEX IF NOT EXISTS "order_complaints_createdById_idx"
  ON "order_complaints"("createdById");

CREATE INDEX IF NOT EXISTS "order_complaint_logs_complaintId_createdAt_idx"
  ON "order_complaint_logs"("complaintId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "order_complaint_logs_actorId_idx"
  ON "order_complaint_logs"("actorId");

CREATE UNIQUE INDEX IF NOT EXISTS "order_complaint_photos_filePath_key"
  ON "order_complaint_photos"("filePath");
CREATE INDEX IF NOT EXISTS "order_complaint_photos_complaintId_idx"
  ON "order_complaint_photos"("complaintId");

DO $complaint_foreign_keys$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaints_orderId_fkey') THEN
    ALTER TABLE "order_complaints"
      ADD CONSTRAINT "order_complaints_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "orders"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaints_replacementOrderId_fkey') THEN
    ALTER TABLE "order_complaints"
      ADD CONSTRAINT "order_complaints_replacementOrderId_fkey"
      FOREIGN KEY ("replacementOrderId") REFERENCES "orders"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaints_createdById_fkey') THEN
    ALTER TABLE "order_complaints"
      ADD CONSTRAINT "order_complaints_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "users"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaints_cancelledById_fkey') THEN
    ALTER TABLE "order_complaints"
      ADD CONSTRAINT "order_complaints_cancelledById_fkey"
      FOREIGN KEY ("cancelledById") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaint_logs_complaintId_fkey') THEN
    ALTER TABLE "order_complaint_logs"
      ADD CONSTRAINT "order_complaint_logs_complaintId_fkey"
      FOREIGN KEY ("complaintId") REFERENCES "order_complaints"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaint_logs_actorId_fkey') THEN
    ALTER TABLE "order_complaint_logs"
      ADD CONSTRAINT "order_complaint_logs_actorId_fkey"
      FOREIGN KEY ("actorId") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaint_photos_complaintId_fkey') THEN
    ALTER TABLE "order_complaint_photos"
      ADD CONSTRAINT "order_complaint_photos_complaintId_fkey"
      FOREIGN KEY ("complaintId") REFERENCES "order_complaints"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_complaint_photos_uploadedById_fkey') THEN
    ALTER TABLE "order_complaint_photos"
      ADD CONSTRAINT "order_complaint_photos_uploadedById_fkey"
      FOREIGN KEY ("uploadedById") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$complaint_foreign_keys$;

-- Server-only tables: no client role access and no public RLS policy.
ALTER TABLE "order_complaints" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_complaint_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_complaint_photos" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "order_complaints", "order_complaint_logs", "order_complaint_photos" FROM PUBLIC;

DO $revoke_complaint_client_roles$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "order_complaints", "order_complaint_logs", "order_complaint_photos" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "order_complaints", "order_complaint_logs", "order_complaint_photos" FROM authenticated';
  END IF;
END
$revoke_complaint_client_roles$;

-- 3. Complaint permissions & built-in role grants.
INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('complaint:view', 'Xem danh sách và chi tiết phiếu khiếu nại', 'complaint'),
  ('complaint:create', 'Tạo phiếu khiếu nại trên đơn đã giao', 'complaint'),
  ('complaint:update', 'Cập nhật ghi chú và ảnh phiếu khiếu nại', 'complaint'),
  ('complaint:review', 'Tiếp nhận kiểm tra và chốt hướng xử lý khiếu nại', 'complaint'),
  ('complaint:close', 'Xác nhận đã xử lý hoặc chuyển lại kiểm tra', 'complaint'),
  ('complaint:cancel', 'Huỷ phiếu khiếu nại khi chưa đóng', 'complaint')
ON CONFLICT ("code") DO NOTHING;

WITH grant_matrix (slug, code) AS (
  VALUES
    ('admin', 'complaint:view'),
    ('admin', 'complaint:create'),
    ('admin', 'complaint:update'),
    ('admin', 'complaint:review'),
    ('admin', 'complaint:close'),
    ('admin', 'complaint:cancel'),
    ('sales', 'complaint:view'),
    ('sales', 'complaint:create'),
    ('sales', 'complaint:update'),
    ('sales', 'complaint:close'),
    ('sales', 'complaint:cancel'),
    ('warehouse', 'complaint:view'),
    ('warehouse', 'complaint:review'),
    ('warehouse', 'complaint:cancel'),
    ('coordinator', 'complaint:view'),
    ('delivery', 'complaint:view')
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

-- 4. Default notification rules for complaint lifecycle events.
INSERT INTO "notification_rules" ("eventCode", "enabled", "excludeActor", "updatedAt")
VALUES
  ('complaint.created', true, true, CURRENT_TIMESTAMP),
  ('complaint.updated', true, true, CURRENT_TIMESTAMP),
  ('complaint.investigating', true, true, CURRENT_TIMESTAMP),
  ('complaint.informed', true, true, CURRENT_TIMESTAMP),
  ('complaint.returned_to_review', true, true, CURRENT_TIMESTAMP),
  ('complaint.processing', true, true, CURRENT_TIMESTAMP),
  ('complaint.resolved', true, true, CURRENT_TIMESTAMP),
  ('complaint.cancelled', true, true, CURRENT_TIMESTAMP)
ON CONFLICT ("eventCode") DO NOTHING;

INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT rules."id", permissions."id"
FROM (VALUES
  ('complaint.created', 'complaint:review'),
  ('complaint.updated', 'complaint:review'),
  ('complaint.investigating', 'complaint:view'),
  ('complaint.informed', 'complaint:view'),
  ('complaint.returned_to_review', 'complaint:review'),
  ('complaint.processing', 'order:update:infor'),
  ('complaint.processing', 'order:update:delivery'),
  ('complaint.processing', 'complaint:view'),
  ('complaint.resolved', 'complaint:view'),
  ('complaint.resolved', 'complaint:review'),
  ('complaint.cancelled', 'complaint:view'),
  ('complaint.cancelled', 'complaint:review'),
  ('complaint.cancelled', 'order:update:infor'),
  ('complaint.cancelled', 'order:update:delivery')
) AS defaults("eventCode", "permissionCode")
JOIN "notification_rules" AS rules ON rules."eventCode" = defaults."eventCode"
JOIN "permissions" AS permissions ON permissions."code" = defaults."permissionCode"
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;

COMMIT;
