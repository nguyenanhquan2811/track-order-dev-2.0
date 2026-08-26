-- Hard-deleting an order also removes its status history. NotificationEvent and
-- UserNotification keep their presentation data through snapshots and SetNull FKs.
ALTER TABLE "order_status_logs"
  DROP CONSTRAINT IF EXISTS "order_status_logs_orderId_fkey";

ALTER TABLE "order_status_logs"
  ADD CONSTRAINT "order_status_logs_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
