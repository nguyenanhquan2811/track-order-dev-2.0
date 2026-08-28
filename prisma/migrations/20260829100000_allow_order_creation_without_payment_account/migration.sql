ALTER TABLE "payment_settings"
ADD COLUMN "allowOrderCreationWithoutPaymentAccount" BOOLEAN NOT NULL DEFAULT false;
