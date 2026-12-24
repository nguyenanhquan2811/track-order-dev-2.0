-- Create per-user table column preferences (hidden columns & custom order).
CREATE TABLE IF NOT EXISTS "user_table_preferences" (
  "userId" INTEGER NOT NULL,
  "tableKey" TEXT NOT NULL,
  "hiddenColumns" JSONB NOT NULL DEFAULT '[]',
  "columnOrder" JSONB NOT NULL DEFAULT '[]',
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "user_table_preferences_pkey" PRIMARY KEY ("userId", "tableKey"),
  CONSTRAINT "user_table_preferences_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

-- Server-only table matching the repository Data API boundary.
ALTER TABLE "user_table_preferences" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "user_table_preferences" FROM PUBLIC;

DO $revoke_user_table_preferences$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "user_table_preferences" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "user_table_preferences" FROM authenticated';
  END IF;
END
$revoke_user_table_preferences$;
