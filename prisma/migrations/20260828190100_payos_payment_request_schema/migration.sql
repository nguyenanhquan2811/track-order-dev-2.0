-- Additive payOS-first schema changes. The PAYOS enum value was committed by
-- 20260828190000_payos_payment_requests before this migration uses it.
CREATE TYPE "PaymentProviderRequestStatus" AS ENUM (
  'PENDING', 'PROVISIONING', 'READY', 'COMPLETED', 'RETRY', 'FAILED', 'CANCEL_PENDING', 'CANCELLED'
);

ALTER TABLE "company_bank_accounts" ALTER COLUMN "provider" SET DEFAULT 'PAYOS';
ALTER TABLE "payment_intents" ALTER COLUMN "provider" SET DEFAULT 'PAYOS';

CREATE TABLE "payment_provider_requests" (
  "id" BIGSERIAL NOT NULL,
  "paymentIntentId" INTEGER NOT NULL,
  "provider" "PaymentProvider" NOT NULL DEFAULT 'PAYOS',
  "providerOrderCode" BIGINT NOT NULL,
  "providerPaymentId" TEXT,
  "status" "PaymentProviderRequestStatus" NOT NULL DEFAULT 'PENDING',
  "qrPayload" TEXT,
  "checkoutUrl" TEXT,
  "destinationBin" TEXT,
  "destinationAccount" TEXT,
  "destinationAccountName" TEXT,
  "providerStatus" TEXT,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "readyAt" TIMESTAMP(3),
  "lastSyncedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_provider_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_provider_requests_order_code_check"
    CHECK ("providerOrderCode" > 0 AND "providerOrderCode" <= 9007199254740991),
  CONSTRAINT "payment_provider_requests_ready_check" CHECK (
    "status" <> 'READY' OR (
      "providerPaymentId" IS NOT NULL AND "qrPayload" IS NOT NULL AND
      "checkoutUrl" IS NOT NULL AND "destinationBin" IS NOT NULL AND
      "destinationAccount" IS NOT NULL AND "destinationAccountName" IS NOT NULL AND
      "readyAt" IS NOT NULL
    )
  ),
  CONSTRAINT "payment_provider_requests_cancelled_check"
    CHECK ("status" <> 'CANCELLED' OR "cancelledAt" IS NOT NULL)
);

CREATE UNIQUE INDEX "payment_provider_requests_paymentIntentId_key"
  ON "payment_provider_requests"("paymentIntentId");
CREATE UNIQUE INDEX "payment_provider_requests_provider_providerOrderCode_key"
  ON "payment_provider_requests"("provider", "providerOrderCode");
CREATE UNIQUE INDEX "payment_provider_requests_provider_providerPaymentId_key"
  ON "payment_provider_requests"("provider", "providerPaymentId");
CREATE INDEX "payment_provider_requests_status_nextAttemptAt_idx"
  ON "payment_provider_requests"("status", "nextAttemptAt");
CREATE INDEX "payment_provider_requests_providerPaymentId_idx"
  ON "payment_provider_requests"("providerPaymentId");

ALTER TABLE "payment_provider_requests" ADD CONSTRAINT "payment_provider_requests_paymentIntentId_fkey"
  FOREIGN KEY ("paymentIntentId") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bank_transactions" ADD COLUMN "providerPaymentId" TEXT;
ALTER TABLE "bank_transactions" ADD COLUMN "providerOrderCode" BIGINT;
CREATE INDEX "bank_transactions_provider_providerPaymentId_idx"
  ON "bank_transactions"("provider", "providerPaymentId");
CREATE INDEX "bank_transactions_provider_providerOrderCode_idx"
  ON "bank_transactions"("provider", "providerOrderCode");

INSERT INTO "payment_worker_state" ("id", "health", "updatedAt")
VALUES ('provisioning', 'UNKNOWN', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
