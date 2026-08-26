-- Invalidate stateless JWT sessions whenever credentials are changed.
ALTER TABLE "users"
ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
