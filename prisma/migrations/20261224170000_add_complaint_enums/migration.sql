-- Add complaint enums and COMPLAINT_ACTIVITY notification type in a dedicated transaction
-- so subsequent migrations can reference the new enum values safely.
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'COMPLAINT_ACTIVITY';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderComplaintStatus') THEN
    CREATE TYPE "OrderComplaintStatus" AS ENUM ('CREATED', 'INVESTIGATING', 'INFORMED', 'PROCESSING', 'RESOLVED', 'CANCELLED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderComplaintVerdict') THEN
    CREATE TYPE "OrderComplaintVerdict" AS ENUM ('INVALID', 'VALID');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderComplaintIssueType') THEN
    CREATE TYPE "OrderComplaintIssueType" AS ENUM ('QUANTITY', 'QUALITY');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderComplaintResolution') THEN
    CREATE TYPE "OrderComplaintResolution" AS ENUM ('INVALID_NO_ACTION', 'NO_COMPENSATION', 'COMPENSATE', 'EXCHANGE', 'NO_EXCHANGE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderComplaintLogAction') THEN
    CREATE TYPE "OrderComplaintLogAction" AS ENUM (
      'CREATED',
      'CONTENT_UPDATED',
      'PHOTO_ADDED',
      'PHOTO_REMOVED',
      'STATUS_CHANGED',
      'DECISION_RECORDED',
      'RETURNED_TO_INVESTIGATING',
      'CHILD_ORDER_CREATED',
      'AUTO_RESOLVED_BY_DELIVERY',
      'CANCELLED'
    );
  END IF;
END
$$;
