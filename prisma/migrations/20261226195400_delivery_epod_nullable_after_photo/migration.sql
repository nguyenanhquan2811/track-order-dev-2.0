-- Allow saving ePOD signature before an after-delivery photo is uploaded.
ALTER TABLE "delivery_epods" ALTER COLUMN "afterPhotoId" DROP NOT NULL;
