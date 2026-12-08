BEGIN;

INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('production:view', 'Xem hồ sơ sản xuất trong phạm vi được phép', 'production'),
  ('production:mark_no_stock', 'Đánh dấu đơn thiếu hàng', 'production'),
  ('production:create_cut_order', 'Lập lệnh cắt', 'production'),
  ('production:view_suppliers', 'Xem nhà cung cấp sản xuất', 'production'),
  ('production:create_supplier', 'Tạo nhà cung cấp sản xuất', 'production'),
  ('production:confirm_supplier_order', 'Xác nhận đã đặt nhà cung cấp', 'production'),
  ('production:start_pulling', 'Xác nhận bắt đầu kéo hàng', 'production'),
  ('production:upload_receipt', 'Tải ảnh chứng từ nhập kho', 'production'),
  ('production:confirm_warehouse_receipt', 'Xác nhận nhập kho', 'production'),
  ('production:start_cutting', 'Xác nhận bắt đầu cắt', 'production'),
  ('production:finish_cutting', 'Xác nhận đã cắt xong', 'production')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "roles" ("slug", "name", "description", "updatedAt") VALUES
  ('procurement', 'Thu Mua', 'Đặt nhà cung cấp và xác nhận kéo hàng', CURRENT_TIMESTAMP),
  ('warehouse', 'Kho', 'Tải chứng từ và xác nhận nhập kho', CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- Catalog/roles are inserted first so the grant query can see their IDs.
-- Legacy slugs are matched as-is; on a fresh DB the seed provisions them.
-- RETURNING makes the version increment atomic and limited to actual additions.
WITH grant_matrix (slug, code) AS (
  VALUES
    ('sales', 'production:view'),
    ('sales', 'production:create_cut_order'),
    ('coordinator', 'production:view'),
    ('coordinator', 'production:mark_no_stock'),
    ('coordinator', 'production:start_cutting'),
    ('coordinator', 'production:finish_cutting'),
    ('procurement', 'production:view'),
    ('procurement', 'production:view_suppliers'),
    ('procurement', 'production:create_supplier'),
    ('procurement', 'production:confirm_supplier_order'),
    ('procurement', 'production:start_pulling'),
    ('warehouse', 'production:view'),
    ('warehouse', 'production:upload_receipt'),
    ('warehouse', 'production:confirm_warehouse_receipt'),
    ('admin', 'production:view'),
    ('admin', 'production:mark_no_stock'),
    ('admin', 'production:create_cut_order'),
    ('admin', 'production:view_suppliers'),
    ('admin', 'production:create_supplier'),
    ('admin', 'production:confirm_supplier_order'),
    ('admin', 'production:start_pulling'),
    ('admin', 'production:upload_receipt'),
    ('admin', 'production:confirm_warehouse_receipt'),
    ('admin', 'production:start_cutting'),
    ('admin', 'production:finish_cutting')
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
