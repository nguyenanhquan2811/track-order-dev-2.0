-- Roll out before enabling the production queue. Its relation filter relies on
-- persisted case IDs having Prisma cuid() v1 shape, not just a leading 'c'.
-- Keep in sync with production-scope.server.ts. This validates existing rows;
-- it does not rewrite IDs, delete cases, or hide invalid rows during rollout.
DO $production_case_identity$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'order_production_cases'::regclass
      AND conname = 'order_production_cases_identity_check'
  ) THEN
    ALTER TABLE "order_production_cases"
      ADD CONSTRAINT "order_production_cases_identity_check"
      CHECK ("id" COLLATE "C" ~ '^c[0-9a-z]{24,29}$' AND "cycle" > 0);
  END IF;
END
$production_case_identity$;
