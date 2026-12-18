-- Expand-only payment foundation. Feature flags remain off and legacy orders are not backfilled.
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'PAYMENT_ACTIVITY';

CREATE TYPE "PaymentProvider" AS ENUM ('SEPAY');
CREATE TYPE "PaymentIntentStatus" AS ENUM ('ACTIVE', 'PAID', 'CANCELLED', 'SUPERSEDED');
CREATE TYPE "PaymentDirection" AS ENUM ('IN', 'OUT');
CREATE TYPE "WebhookInboxStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'RETRY', 'PROCESSED', 'FAILED');
CREATE TYPE "BankTransactionStatus" AS ENUM ('UNMATCHED', 'NEEDS_REVIEW', 'AUTO_APPROVED', 'MANUALLY_ALLOCATED', 'IGNORED', 'DISPUTED');
CREATE TYPE "ProviderTransactionNamespace" AS ENUM ('SEPAY_WEBHOOK_ID', 'SEPAY_API_V2_ID');
CREATE TYPE "PaymentAllocationSource" AS ENUM ('AUTO', 'MANUAL_TRANSACTION');
CREATE TYPE "PaymentReconciliationStatus" AS ENUM ('UNRECONCILED', 'RECONCILED', 'NOT_APPLICABLE', 'DISPUTED');
CREATE TYPE "PaymentReviewReason" AS ENUM (
  'AMOUNT_UNDERPAID', 'AMOUNT_OVERPAID', 'MULTIPLE_TRANSFERS_NOT_SUPPORTED',
  'PAYMENT_CODE_MISSING', 'PAYMENT_CODE_UNKNOWN', 'AMBIGUOUS_PAYMENT_CODE',
  'DESTINATION_ACCOUNT_MISMATCH', 'INTENT_CANCELLED', 'SUPERSEDED_INTENT',
  'ORDER_CANCELLED', 'ORDER_ALREADY_PAID', 'AUTO_APPROVAL_LIMIT_EXCEEDED',
  'TRANSACTION_ALREADY_ALLOCATED', 'PRIOR_TRANSACTION_FOR_INTENT',
  'UNVERIFIED_PROVIDER_EVENT', 'AMBIGUOUS_PROVIDER_CORRELATION', 'PROCESSING_FAILED',
  'AUTO_APPROVAL_DISABLED', 'SHADOW_MODE', 'OUTBOUND_TRANSACTION'
);
CREATE TYPE "PaymentReviewStatus" AS ENUM ('OPEN', 'RESOLVED', 'IGNORED', 'DISPUTED');
CREATE TYPE "PaymentReviewResolution" AS ENUM ('LINKED', 'APPROVED', 'REJECTED', 'RELEASED', 'IGNORED', 'DISPUTED');
CREATE TYPE "PaymentEvidenceRetentionStatus" AS ENUM ('ACTIVE', 'PURGED');
CREATE TYPE "PaymentActorType" AS ENUM ('USER', 'SYSTEM', 'CUSTOMER');
CREATE TYPE "PaymentDecisionSource" AS ENUM ('AUTO', 'MANUAL_TRANSACTION', 'MANUAL_EVIDENCE', 'SYSTEM', 'CUSTOMER');
CREATE TYPE "PaymentWorkerHealth" AS ENUM ('UNKNOWN', 'HEALTHY', 'DEGRADED', 'FAILED');

ALTER TABLE "orders" ADD COLUMN "totalAmount" BIGINT;
ALTER TABLE "orders" ADD CONSTRAINT "orders_totalAmount_positive_vnd_check"
  CHECK ("totalAmount" IS NULL OR ("totalAmount" > 0 AND "totalAmount" <= 9999999999999));

CREATE TABLE "company_bank_accounts" (
  "id" SERIAL NOT NULL,
  "provider" "PaymentProvider" NOT NULL DEFAULT 'SEPAY',
  "bankBin" TEXT NOT NULL,
  "bankCode" TEXT NOT NULL,
  "bankName" TEXT NOT NULL,
  "accountNumber" TEXT NOT NULL,
  "accountName" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "company_bank_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "company_bank_accounts_identity_nonempty_check" CHECK (
    length(btrim("bankBin")) > 0 AND length(btrim("bankCode")) > 0 AND
    length(btrim("bankName")) > 0 AND length(btrim("accountNumber")) > 0 AND
    length(btrim("accountName")) > 0
  )
);

CREATE UNIQUE INDEX "company_bank_accounts_provider_bankBin_accountNumber_key"
  ON "company_bank_accounts"("provider", "bankBin", "accountNumber");
CREATE INDEX "company_bank_accounts_isActive_isDefault_idx"
  ON "company_bank_accounts"("isActive", "isDefault");
CREATE UNIQUE INDEX "company_bank_accounts_one_active_default_key"
  ON "company_bank_accounts" ((1)) WHERE "isActive" = true AND "isDefault" = true;

CREATE TABLE "payment_settings" (
  "id" INTEGER NOT NULL,
  "defaultBankAccountId" INTEGER,
  "autoApprovalEnabled" BOOLEAN NOT NULL DEFAULT false,
  "autoApprovalMaxAmount" BIGINT NOT NULL DEFAULT 50000000,
  "evidenceEnabled" BOOLEAN NOT NULL DEFAULT false,
  "evidenceDelayMinutes" INTEGER NOT NULL DEFAULT 15,
  "updatedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_settings_singleton_check" CHECK ("id" = 1),
  CONSTRAINT "payment_settings_max_amount_check" CHECK (
    "autoApprovalMaxAmount" > 0 AND "autoApprovalMaxAmount" <= 9999999999999
  ),
  CONSTRAINT "payment_settings_evidence_delay_check" CHECK (
    "evidenceDelayMinutes" >= 0 AND "evidenceDelayMinutes" <= 10080
  )
);
CREATE INDEX "payment_settings_defaultBankAccountId_idx" ON "payment_settings"("defaultBankAccountId");

CREATE TABLE "payment_intents" (
  "id" SERIAL NOT NULL,
  "publicId" UUID NOT NULL DEFAULT gen_random_uuid(),
  "orderId" INTEGER NOT NULL,
  "bankAccountId" INTEGER NOT NULL,
  "expectedAmount" BIGINT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'VND',
  "paymentCode" TEXT NOT NULL,
  "provider" "PaymentProvider" NOT NULL DEFAULT 'SEPAY',
  "bankBinSnapshot" TEXT NOT NULL,
  "bankCodeSnapshot" TEXT NOT NULL,
  "bankNameSnapshot" TEXT NOT NULL,
  "accountNumberSnapshot" TEXT NOT NULL,
  "accountNameSnapshot" TEXT NOT NULL,
  "status" "PaymentIntentStatus" NOT NULL DEFAULT 'ACTIVE',
  "paidAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_intents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_intents_amount_check" CHECK ("expectedAmount" > 0 AND "expectedAmount" <= 9999999999999),
  CONSTRAINT "payment_intents_currency_check" CHECK ("currency" = 'VND'),
  CONSTRAINT "payment_intents_payment_code_check" CHECK ("paymentCode" ~ '^BH[0-9]{3,5}$'),
  CONSTRAINT "payment_intents_lifecycle_check" CHECK (
    ("status" = 'ACTIVE' AND "closedAt" IS NULL AND "paidAt" IS NULL) OR
    ("status" = 'PAID' AND "closedAt" IS NOT NULL AND "paidAt" IS NOT NULL) OR
    ("status" IN ('CANCELLED', 'SUPERSEDED') AND "closedAt" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "payment_intents_publicId_key" ON "payment_intents"("publicId");
CREATE UNIQUE INDEX "payment_intents_one_active_per_order_key" ON "payment_intents"("orderId") WHERE "status" = 'ACTIVE';
CREATE INDEX "payment_intents_orderId_status_idx" ON "payment_intents"("orderId", "status");
CREATE INDEX "payment_intents_paymentCode_idx" ON "payment_intents"("paymentCode");
CREATE INDEX "payment_intents_bankAccountId_idx" ON "payment_intents"("bankAccountId");

CREATE TABLE "webhook_inbox" (
  "id" BIGSERIAL NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "deliveryFingerprint" TEXT NOT NULL,
  "rawBody" TEXT,
  "safeHeaders" JSONB,
  "providerTimestamp" TIMESTAMP(3) NOT NULL,
  "status" "WebhookInboxStatus" NOT NULL DEFAULT 'RECEIVED',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "processedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "retentionDeletedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_inbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_inbox_raw_retention_check" CHECK (
    ("retentionDeletedAt" IS NULL) OR ("rawBody" IS NULL AND "safeHeaders" IS NULL)
  )
);
CREATE UNIQUE INDEX "webhook_inbox_deliveryFingerprint_key" ON "webhook_inbox"("deliveryFingerprint");
CREATE INDEX "webhook_inbox_status_nextAttemptAt_idx" ON "webhook_inbox"("status", "nextAttemptAt");
CREATE INDEX "webhook_inbox_receivedAt_idx" ON "webhook_inbox"("receivedAt");

CREATE TABLE "bank_transactions" (
  "id" BIGSERIAL NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "webhookInboxId" BIGINT,
  "direction" "PaymentDirection" NOT NULL,
  "destinationAccount" TEXT NOT NULL,
  "amount" BIGINT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "content" TEXT,
  "bankReference" TEXT,
  "paymentCode" TEXT,
  "status" "BankTransactionStatus" NOT NULL DEFAULT 'UNMATCHED',
  "reconciliationStatus" "PaymentReconciliationStatus" NOT NULL DEFAULT 'UNRECONCILED',
  "reconciledAt" TIMESTAMP(3),
  "reconciliationNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "bank_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_transactions_amount_check" CHECK ("amount" > 0 AND "amount" <= 9999999999999),
  CONSTRAINT "bank_transactions_reconciliation_check" CHECK (
    ("reconciliationStatus" = 'UNRECONCILED' AND "reconciledAt" IS NULL) OR
    ("reconciliationStatus" <> 'UNRECONCILED')
  )
);
CREATE INDEX "bank_transactions_provider_occurredAt_idx" ON "bank_transactions"("provider", "occurredAt");
CREATE INDEX "bank_transactions_destinationAccount_occurredAt_idx" ON "bank_transactions"("destinationAccount", "occurredAt");
CREATE INDEX "bank_transactions_paymentCode_idx" ON "bank_transactions"("paymentCode");
CREATE INDEX "bank_transactions_status_createdAt_idx" ON "bank_transactions"("status", "createdAt");
CREATE INDEX "bank_transactions_reconciliationStatus_occurredAt_idx" ON "bank_transactions"("reconciliationStatus", "occurredAt");

CREATE TABLE "provider_transaction_identifiers" (
  "id" BIGSERIAL NOT NULL,
  "bankTransactionId" BIGINT NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "namespace" "ProviderTransactionNamespace" NOT NULL,
  "externalId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "provider_transaction_identifiers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "provider_transaction_identifiers_externalId_check" CHECK (length(btrim("externalId")) > 0)
);
CREATE UNIQUE INDEX "provider_transaction_identifiers_provider_namespace_externalId_key"
  ON "provider_transaction_identifiers"("provider", "namespace", "externalId");
CREATE INDEX "provider_transaction_identifiers_bankTransactionId_idx"
  ON "provider_transaction_identifiers"("bankTransactionId");

CREATE TABLE "payment_allocations" (
  "id" BIGSERIAL NOT NULL,
  "bankTransactionId" BIGINT NOT NULL,
  "paymentIntentId" INTEGER NOT NULL,
  "allocatedAmount" BIGINT NOT NULL,
  "source" "PaymentAllocationSource" NOT NULL,
  "allocatedById" INTEGER,
  "note" TEXT,
  "releasedAt" TIMESTAMP(3),
  "releasedById" INTEGER,
  "releaseNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_allocations_amount_check" CHECK ("allocatedAmount" > 0 AND "allocatedAmount" <= 9999999999999),
  CONSTRAINT "payment_allocations_release_check" CHECK (
    ("releasedAt" IS NULL AND "releasedById" IS NULL AND "releaseNote" IS NULL) OR "releasedAt" IS NOT NULL
  )
);
CREATE UNIQUE INDEX "payment_allocations_one_active_per_transaction_key"
  ON "payment_allocations"("bankTransactionId") WHERE "releasedAt" IS NULL;
CREATE INDEX "payment_allocations_paymentIntentId_releasedAt_idx" ON "payment_allocations"("paymentIntentId", "releasedAt");
CREATE INDEX "payment_allocations_bankTransactionId_releasedAt_idx" ON "payment_allocations"("bankTransactionId", "releasedAt");

CREATE TABLE "payment_review_cases" (
  "id" BIGSERIAL NOT NULL,
  "bankTransactionId" BIGINT NOT NULL,
  "paymentIntentId" INTEGER,
  "orderId" INTEGER,
  "reason" "PaymentReviewReason" NOT NULL,
  "candidateCode" TEXT,
  "status" "PaymentReviewStatus" NOT NULL DEFAULT 'OPEN',
  "resolution" "PaymentReviewResolution",
  "resolutionNote" TEXT,
  "resolvedById" INTEGER,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_review_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_review_cases_resolution_check" CHECK (
    ("status" = 'OPEN' AND "resolution" IS NULL AND "resolvedAt" IS NULL) OR
    ("status" <> 'OPEN' AND "resolution" IS NOT NULL AND "resolvedAt" IS NOT NULL)
  )
);
CREATE INDEX "payment_review_cases_status_createdAt_idx" ON "payment_review_cases"("status", "createdAt");
CREATE INDEX "payment_review_cases_bankTransactionId_idx" ON "payment_review_cases"("bankTransactionId");
CREATE INDEX "payment_review_cases_paymentIntentId_idx" ON "payment_review_cases"("paymentIntentId");
CREATE INDEX "payment_review_cases_orderId_idx" ON "payment_review_cases"("orderId");

CREATE TABLE "payment_evidence_submissions" (
  "id" BIGSERIAL NOT NULL,
  "publicId" UUID NOT NULL DEFAULT gen_random_uuid(),
  "paymentIntentId" INTEGER NOT NULL,
  "trackingTokenId" INTEGER,
  "mutationId" UUID NOT NULL,
  "customerNote" TEXT,
  "retentionDeletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_evidence_submissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_evidence_submissions_note_check" CHECK ("customerNote" IS NULL OR length("customerNote") <= 1000),
  CONSTRAINT "payment_evidence_submissions_retention_check" CHECK ("retentionDeletedAt" IS NULL OR "customerNote" IS NULL)
);
CREATE UNIQUE INDEX "payment_evidence_submissions_publicId_key" ON "payment_evidence_submissions"("publicId");
CREATE UNIQUE INDEX "payment_evidence_submissions_mutationId_key" ON "payment_evidence_submissions"("mutationId");
CREATE UNIQUE INDEX "payment_evidence_submissions_paymentIntentId_key" ON "payment_evidence_submissions"("paymentIntentId");
CREATE INDEX "payment_evidence_submissions_trackingTokenId_idx" ON "payment_evidence_submissions"("trackingTokenId");

CREATE TABLE "payment_evidence_files" (
  "id" BIGSERIAL NOT NULL,
  "submissionId" BIGINT NOT NULL,
  "storageBucket" TEXT NOT NULL,
  "storageKey" TEXT,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "retentionStatus" "PaymentEvidenceRetentionStatus" NOT NULL DEFAULT 'ACTIVE',
  "retentionDeletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_evidence_files_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_evidence_files_size_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 5242880),
  CONSTRAINT "payment_evidence_files_mime_check" CHECK ("mimeType" IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')),
  CONSTRAINT "payment_evidence_files_hash_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "payment_evidence_files_retention_check" CHECK (
    ("retentionStatus" = 'ACTIVE' AND "storageKey" IS NOT NULL AND "retentionDeletedAt" IS NULL) OR
    ("retentionStatus" = 'PURGED' AND "storageKey" IS NULL AND "retentionDeletedAt" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "payment_evidence_files_storageKey_key" ON "payment_evidence_files"("storageKey");
CREATE INDEX "payment_evidence_files_submissionId_idx" ON "payment_evidence_files"("submissionId");
CREATE INDEX "payment_evidence_files_retentionStatus_createdAt_idx" ON "payment_evidence_files"("retentionStatus", "createdAt");

CREATE TABLE "payment_evidence_upload_tickets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "paymentIntentId" INTEGER NOT NULL,
  "trackingTokenId" INTEGER,
  "storageBucket" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "expectedMimeType" TEXT NOT NULL,
  "expectedSizeBytes" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_evidence_upload_tickets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_evidence_upload_tickets_size_check" CHECK ("expectedSizeBytes" > 0 AND "expectedSizeBytes" <= 5242880),
  CONSTRAINT "payment_evidence_upload_tickets_mime_check" CHECK ("expectedMimeType" IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'))
);
CREATE UNIQUE INDEX "payment_evidence_upload_tickets_storageKey_key" ON "payment_evidence_upload_tickets"("storageKey");
CREATE INDEX "payment_evidence_upload_tickets_expiresAt_consumedAt_idx" ON "payment_evidence_upload_tickets"("expiresAt", "consumedAt");
CREATE INDEX "payment_evidence_upload_tickets_paymentIntentId_idx" ON "payment_evidence_upload_tickets"("paymentIntentId");
CREATE INDEX "payment_evidence_upload_tickets_trackingTokenId_idx" ON "payment_evidence_upload_tickets"("trackingTokenId");

CREATE TABLE "payment_audit_events" (
  "id" BIGSERIAL NOT NULL,
  "eventType" TEXT NOT NULL,
  "orderId" INTEGER,
  "paymentIntentId" INTEGER,
  "bankTransactionId" BIGINT,
  "actorType" "PaymentActorType" NOT NULL,
  "actorId" INTEGER,
  "actorDisplay" TEXT,
  "decisionSource" "PaymentDecisionSource" NOT NULL,
  "reason" "PaymentReviewReason",
  "metadata" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_audit_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "payment_audit_events_orderId_createdAt_idx" ON "payment_audit_events"("orderId", "createdAt");
CREATE INDEX "payment_audit_events_paymentIntentId_createdAt_idx" ON "payment_audit_events"("paymentIntentId", "createdAt");
CREATE INDEX "payment_audit_events_bankTransactionId_createdAt_idx" ON "payment_audit_events"("bankTransactionId", "createdAt");

CREATE TABLE "payment_worker_state" (
  "id" TEXT NOT NULL,
  "apiV2Cursor" TEXT,
  "lastAttemptAt" TIMESTAMP(3),
  "lastSuccessAt" TIMESTAMP(3),
  "lastWebhookReceivedAt" TIMESTAMP(3),
  "health" "PaymentWorkerHealth" NOT NULL DEFAULT 'UNKNOWN',
  "lastError" TEXT,
  "lastProcessedCount" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_worker_state_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_defaultBankAccountId_fkey"
  FOREIGN KEY ("defaultBankAccountId") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_bankAccountId_fkey"
  FOREIGN KEY ("bankAccountId") REFERENCES "company_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_webhookInboxId_fkey"
  FOREIGN KEY ("webhookInboxId") REFERENCES "webhook_inbox"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "provider_transaction_identifiers" ADD CONSTRAINT "provider_transaction_identifiers_bankTransactionId_fkey"
  FOREIGN KEY ("bankTransactionId") REFERENCES "bank_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_bankTransactionId_fkey"
  FOREIGN KEY ("bankTransactionId") REFERENCES "bank_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_paymentIntentId_fkey"
  FOREIGN KEY ("paymentIntentId") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_allocatedById_fkey"
  FOREIGN KEY ("allocatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_releasedById_fkey"
  FOREIGN KEY ("releasedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_review_cases" ADD CONSTRAINT "payment_review_cases_bankTransactionId_fkey"
  FOREIGN KEY ("bankTransactionId") REFERENCES "bank_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_review_cases" ADD CONSTRAINT "payment_review_cases_paymentIntentId_fkey"
  FOREIGN KEY ("paymentIntentId") REFERENCES "payment_intents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_review_cases" ADD CONSTRAINT "payment_review_cases_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_review_cases" ADD CONSTRAINT "payment_review_cases_resolvedById_fkey"
  FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_evidence_submissions" ADD CONSTRAINT "payment_evidence_submissions_paymentIntentId_fkey"
  FOREIGN KEY ("paymentIntentId") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_evidence_submissions" ADD CONSTRAINT "payment_evidence_submissions_trackingTokenId_fkey"
  FOREIGN KEY ("trackingTokenId") REFERENCES "tracking_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_evidence_files" ADD CONSTRAINT "payment_evidence_files_submissionId_fkey"
  FOREIGN KEY ("submissionId") REFERENCES "payment_evidence_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_evidence_upload_tickets" ADD CONSTRAINT "payment_evidence_upload_tickets_paymentIntentId_fkey"
  FOREIGN KEY ("paymentIntentId") REFERENCES "payment_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_evidence_upload_tickets" ADD CONSTRAINT "payment_evidence_upload_tickets_trackingTokenId_fkey"
  FOREIGN KEY ("trackingTokenId") REFERENCES "tracking_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_audit_events" ADD CONSTRAINT "payment_audit_events_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_audit_events" ADD CONSTRAINT "payment_audit_events_paymentIntentId_fkey"
  FOREIGN KEY ("paymentIntentId") REFERENCES "payment_intents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_audit_events" ADD CONSTRAINT "payment_audit_events_bankTransactionId_fkey"
  FOREIGN KEY ("bankTransactionId") REFERENCES "bank_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_audit_events" ADD CONSTRAINT "payment_audit_events_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Referenced bank identity is immutable. Operational/default flags may still change.
CREATE OR REPLACE FUNCTION prevent_referenced_bank_identity_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payment_intents" WHERE "bankAccountId" = OLD."id") AND (
    NEW."provider" IS DISTINCT FROM OLD."provider" OR
    NEW."bankBin" IS DISTINCT FROM OLD."bankBin" OR
    NEW."bankCode" IS DISTINCT FROM OLD."bankCode" OR
    NEW."bankName" IS DISTINCT FROM OLD."bankName" OR
    NEW."accountNumber" IS DISTINCT FROM OLD."accountNumber" OR
    NEW."accountName" IS DISTINCT FROM OLD."accountName"
  ) THEN
    RAISE EXCEPTION 'referenced company bank identity is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "company_bank_accounts_immutable_identity"
  BEFORE UPDATE ON "company_bank_accounts"
  FOR EACH ROW EXECUTE FUNCTION prevent_referenced_bank_identity_update();

-- Payment audit is append-only, including for privileged database roles.
CREATE OR REPLACE FUNCTION prevent_payment_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
    NEW."eventType" IS NOT DISTINCT FROM OLD."eventType" AND
    NEW."actorType" IS NOT DISTINCT FROM OLD."actorType" AND
    (NEW."actorId" IS NULL OR NEW."actorId" IS NOT DISTINCT FROM OLD."actorId") AND
    NEW."actorDisplay" IS NOT DISTINCT FROM OLD."actorDisplay" AND
    NEW."decisionSource" IS NOT DISTINCT FROM OLD."decisionSource" AND
    NEW."reason" IS NOT DISTINCT FROM OLD."reason" AND
    NEW."metadata" IS NOT DISTINCT FROM OLD."metadata" AND
    NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt" AND
    (NEW."orderId" IS NULL OR NEW."orderId" IS NOT DISTINCT FROM OLD."orderId") AND
    (NEW."paymentIntentId" IS NULL OR NEW."paymentIntentId" IS NOT DISTINCT FROM OLD."paymentIntentId") AND
    (NEW."bankTransactionId" IS NULL OR NEW."bankTransactionId" IS NOT DISTINCT FROM OLD."bankTransactionId")
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'payment_audit_events is append-only';
END $$;
CREATE TRIGGER "payment_audit_events_no_update"
  BEFORE UPDATE ON "payment_audit_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_payment_audit_mutation();
CREATE TRIGGER "payment_audit_events_no_delete"
  BEFORE DELETE ON "payment_audit_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_payment_audit_mutation();

-- A customer submission can contain at most three finalized files.
CREATE OR REPLACE FUNCTION enforce_payment_evidence_file_limit()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "payment_evidence_submissions" WHERE "id" = NEW."submissionId" FOR UPDATE;
  IF (SELECT count(*) FROM "payment_evidence_files" WHERE "submissionId" = NEW."submissionId") >= 3 THEN
    RAISE EXCEPTION 'payment evidence submission accepts at most three files';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "payment_evidence_files_max_three"
  BEFORE INSERT ON "payment_evidence_files"
  FOR EACH ROW EXECUTE FUNCTION enforce_payment_evidence_file_limit();

INSERT INTO "payment_settings" (
  "id", "autoApprovalEnabled", "autoApprovalMaxAmount", "evidenceEnabled", "evidenceDelayMinutes", "updatedAt"
) VALUES (1, false, 50000000, false, 15, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "payment_worker_state" ("id", "health", "updatedAt") VALUES
  ('inbox', 'UNKNOWN', CURRENT_TIMESTAMP),
  ('reconciliation', 'UNKNOWN', CURRENT_TIMESTAMP),
  ('retention', 'UNKNOWN', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "permissions" ("code", "description", "group") VALUES
  ('payment:transaction:view', 'Xem giao dịch thanh toán chuẩn hóa', 'payment'),
  ('payment:transaction:raw:view', 'Xem raw payload giao dịch thanh toán', 'payment'),
  ('payment:reconcile', 'Thực hiện đối soát thanh toán', 'payment'),
  ('payment:settings:view', 'Xem cấu hình thanh toán', 'payment'),
  ('payment:settings:update', 'Cập nhật cấu hình thanh toán', 'payment')
ON CONFLICT ("code") DO UPDATE SET
  "description" = EXCLUDED."description",
  "group" = EXCLUDED."group";

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."code" IN (
  'payment:transaction:view', 'payment:transaction:raw:view', 'payment:reconcile'
)
WHERE r."slug" = 'accountant'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."code" LIKE 'payment:%'
WHERE r."slug" = 'admin'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "notification_rules" (
  "eventCode", "enabled", "excludeActor", "updatedAt"
) VALUES ('payment.activity', true, true, CURRENT_TIMESTAMP)
ON CONFLICT ("eventCode") DO NOTHING;

INSERT INTO "notification_rule_permissions" ("notificationRuleId", "permissionId")
SELECT rule."id", permission."id"
FROM "notification_rules" rule
JOIN "permissions" permission ON permission."code" IN ('payment:transaction:view', 'payment:view')
WHERE rule."eventCode" = 'payment.activity'
ON CONFLICT ("notificationRuleId", "permissionId") DO NOTHING;
