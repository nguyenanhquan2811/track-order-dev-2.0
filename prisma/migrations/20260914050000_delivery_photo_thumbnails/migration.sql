-- Additive: existing photos keep NULL and remain viewable on demand.
ALTER TABLE "delivery_photos"
  ADD COLUMN "thumbnailPath" TEXT,
  ADD COLUMN "thumbnailSize" INTEGER;
