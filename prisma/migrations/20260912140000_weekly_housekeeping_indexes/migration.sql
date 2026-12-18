-- Support bounded weekly retention scans while keeping Free-tier index
-- overhead small. Orphan checks use hash/anti joins instead of extra indexes.
CREATE INDEX IF NOT EXISTS "user_notifications_createdAt_idx"
ON "user_notifications"("createdAt");

CREATE INDEX IF NOT EXISTS "notification_events_createdAt_idx"
ON "notification_events"("createdAt");
