-- C1 is SQL-only; the typed server repository uses bound parameters.
-- Deliberately no cascading FK: issued uploads must remain discoverable after
-- an order/case hard delete. A consumed row is retained for explicit retention.
BEGIN;
CREATE TABLE IF NOT EXISTS public.production_receipt_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id INTEGER NOT NULL CHECK (order_id > 0),
  case_id TEXT NOT NULL CHECK (case_id ~ '^c[0-9a-z]{24,29}$'),
  cycle INTEGER NOT NULL CHECK (cycle > 0),
  case_version INTEGER NOT NULL CHECK (case_version >= 0),
  order_version INTEGER NOT NULL CHECK (order_version >= 0),
  actor_id INTEGER NOT NULL CHECK (actor_id > 0),
  kind TEXT NOT NULL CHECK (kind IN ('GOODS', 'DELIVERY_NOTE')),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp() + INTERVAL '20 minutes',
  verify_after TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
  verified_at TIMESTAMPTZ,
  digest TEXT CHECK (digest ~ '^[a-f0-9]{64}$'),
  consumed_at TIMESTAMPTZ,
  discarded_at TIMESTAMPTZ,
  retry_cleanup_at TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
  CHECK (expires_at > created_at),
  CHECK ((verified_at IS NULL) = (digest IS NULL)),
  CHECK (verified_at IS NULL OR verified_at < expires_at),
  CHECK (consumed_at IS NULL OR (verified_at IS NOT NULL AND discarded_at IS NULL))
);
CREATE INDEX IF NOT EXISTS production_receipt_evidence_scope_idx
  ON public.production_receipt_evidence (case_id, cycle, case_version, order_version, actor_id);
CREATE INDEX IF NOT EXISTS production_receipt_evidence_actor_rate_idx
  ON public.production_receipt_evidence (actor_id, created_at);
CREATE INDEX IF NOT EXISTS production_receipt_evidence_order_rate_idx
  ON public.production_receipt_evidence (order_id, created_at);
CREATE INDEX IF NOT EXISTS production_receipt_evidence_cleanup_idx
  ON public.production_receipt_evidence (created_at, id) WHERE consumed_at IS NULL;
ALTER TABLE public.production_receipt_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.production_receipt_evidence FROM PUBLIC;
DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.production_receipt_evidence FROM %I', app_role);
    END IF;
  END LOOP;
END $$;
COMMIT;
