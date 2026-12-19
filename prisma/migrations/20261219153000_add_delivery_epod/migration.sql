CREATE TABLE "delivery_epods" (
  "id" TEXT NOT NULL,
  "orderId" INTEGER NOT NULL,
  "orderCode" TEXT NOT NULL,
  "actorId" INTEGER NOT NULL,
  "afterPhotoId" INTEGER NOT NULL,
  "recipientName" TEXT NOT NULL,
  "recipientType" TEXT NOT NULL,
  "deliveredItems" JSONB NOT NULL,
  "signaturePng" BYTEA NOT NULL,
  "signatureSize" INTEGER NOT NULL,
  "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "delivery_epods_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_epods_signature_size_check" CHECK ("signatureSize" > 0 AND "signatureSize" <= 262144),
  CONSTRAINT "delivery_epods_signature_png_check" CHECK (octet_length("signaturePng") = "signatureSize"),
  CONSTRAINT "delivery_epods_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "delivery_epods_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "delivery_epods_afterPhotoId_fkey" FOREIGN KEY ("afterPhotoId") REFERENCES "delivery_photos"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "delivery_epods_orderId_key" ON "delivery_epods"("orderId");
CREATE UNIQUE INDEX "delivery_epods_afterPhotoId_key" ON "delivery_epods"("afterPhotoId");
CREATE INDEX "delivery_epods_actorId_capturedAt_idx" ON "delivery_epods"("actorId", "capturedAt");
ALTER TABLE "delivery_epods" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "delivery_epods" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "delivery_epods" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "delivery_epods" FROM authenticated;
  END IF;
END $$;
