-- sessionVersion is now the single authoritative revocation mechanism.
ALTER TABLE "users" DROP COLUMN IF EXISTS "sessionRefreshRequestedAt";
