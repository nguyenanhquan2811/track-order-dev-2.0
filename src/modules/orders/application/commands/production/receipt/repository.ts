import "server-only";

import { Prisma } from "@prisma/client";
import type { IssueReceiptInput, ReceiptBinding, ReceiptKind, ReceiptMimeType, ReceiptObject } from "./input";

type Tx = Prisma.TransactionClient;
type TicketId = { evidenceId: string; kind: ReceiptKind };
type Ticket = TicketId & { mimeType: ReceiptMimeType; sizeBytes: number; verified: boolean; valid: boolean };
const binding = (b: ReceiptBinding) => Prisma.sql`
  e.actor_id = ${b.actorId} AND e.order_id = ${b.orderId} AND e.case_id = ${b.caseId}
  AND e.cycle = ${b.cycle} AND e.case_version = ${b.caseVersion} AND e.order_version = ${b.orderVersion}`;
const usable = Prisma.sql`e.discarded_at IS NULL AND e.consumed_at IS NULL`;

// Order lock serializes the order budget/slot count. One transaction advisory
// lock per actor also serializes that actor's budget across different orders.
export async function reserveReceipt(tx: Tx, b: ReceiptBinding, input: IssueReceiptInput) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(1710988421, ${b.actorId}::int)`;
  const [ticket] = await tx.$queryRaw<Array<{ evidenceId: string; expiresAt: Date }>>`
    INSERT INTO public.production_receipt_evidence
      (order_id, case_id, cycle, case_version, order_version, actor_id, kind, mime_type, size_bytes)
    SELECT ${b.orderId}, ${b.caseId}, ${b.cycle}, ${b.caseVersion}, ${b.orderVersion}, ${b.actorId},
           ${input.kind}, ${input.mimeType}, ${input.sizeBytes}
    WHERE (SELECT count(*) FROM public.production_receipt_evidence WHERE actor_id = ${b.actorId}
           AND created_at > statement_timestamp() - INTERVAL '1 hour') < 12
      AND (SELECT count(*) FROM public.production_receipt_evidence WHERE order_id = ${b.orderId}
           AND created_at > statement_timestamp() - INTERVAL '24 hours') < 24
      AND (SELECT count(*) FROM public.production_receipt_evidence e WHERE ${binding(b)} AND ${usable}
           AND e.kind = ${input.kind} AND (e.verified_at IS NOT NULL OR e.expires_at > statement_timestamp())) < 3
    RETURNING id::text AS "evidenceId", expires_at AS "expiresAt"`;
  return ticket;
}

export async function findReceipt(tx: Tx, b: ReceiptBinding, evidenceId: string) {
  const [row] = await tx.$queryRaw<Ticket[]>`
    SELECT id::text AS "evidenceId", kind, mime_type AS "mimeType", size_bytes AS "sizeBytes",
           verified_at IS NOT NULL AS verified, expires_at > statement_timestamp() AS valid
    FROM public.production_receipt_evidence e
    WHERE id = ${evidenceId}::uuid AND ${binding(b)} AND ${usable}`;
  return row;
}

export async function claimVerification(tx: Tx, b: ReceiptBinding, evidenceId: string) {
  return (await tx.$executeRaw`
    UPDATE public.production_receipt_evidence e SET verify_after = statement_timestamp() + INTERVAL '15 seconds'
    WHERE id = ${evidenceId}::uuid AND ${binding(b)} AND ${usable} AND verified_at IS NULL
      AND expires_at > statement_timestamp() AND verify_after <= statement_timestamp()`) === 1;
}

export async function saveVerification(tx: Tx, b: ReceiptBinding, evidenceId: string, digest: string) {
  return (await tx.$executeRaw`
    UPDATE public.production_receipt_evidence e SET verified_at = statement_timestamp(), digest = ${digest}
    WHERE id = ${evidenceId}::uuid AND ${binding(b)} AND ${usable} AND verified_at IS NULL
      AND expires_at > statement_timestamp()`) === 1;
}

export function listVerifiedReceipts(tx: Tx, b: ReceiptBinding) {
  return tx.$queryRaw<TicketId[]>`
    SELECT id::text AS "evidenceId", kind FROM public.production_receipt_evidence e
    WHERE ${binding(b)} AND ${usable} AND verified_at IS NOT NULL
    ORDER BY created_at, id LIMIT 6`;
}

export type ConsumedReceiptRow = ReceiptObject & { consumedAt: Date };

export function listConsumedReceipts(
  db: Pick<Tx, "$queryRaw">,
  orderId: number,
  options?: { caseId?: string },
) {
  return db.$queryRaw<ConsumedReceiptRow[]>`
    SELECT e.id::text AS "evidenceId", e.order_id AS "orderId", e.case_id AS "caseId",
           e.cycle, e.actor_id AS "actorId", e.kind, e.consumed_at AS "consumedAt"
    FROM public.production_receipt_evidence e
    WHERE e.order_id = ${orderId}
      ${options?.caseId ? Prisma.sql`AND e.case_id = ${options.caseId}` : Prisma.empty}
      AND e.consumed_at IS NOT NULL
      AND e.verified_at IS NOT NULL
      AND e.discarded_at IS NULL
    ORDER BY e.cycle DESC, e.created_at ASC, e.id ASC
    LIMIT 60`;
}

// Caller holds the Order lock and has verified the active snapshot. Mark only;
// the existing cleanup lease and quarantine govern physical deletion.
export async function discardUnconsumedReceipt(tx: Tx, b: ReceiptBinding, evidenceId: string, options?: { pendingOnly: true }) {
  return (await tx.$executeRaw`
    UPDATE public.production_receipt_evidence e SET discarded_at = statement_timestamp()
    WHERE id = ${evidenceId}::uuid AND ${binding(b)} AND ${usable}
    ${options?.pendingOnly ? Prisma.sql`AND e.verified_at IS NULL` : Prisma.empty}`) === 1;
}

// In the same transaction as the Order lock/CAS, case advance and audit. Requires
// at least 1 verified receipt photo; consumes all verified photos in this snapshot.
export async function consumeReceiptEvidence(tx: Tx, b: ReceiptBinding): Promise<ReceiptKind[]> {
  const rows = await tx.$queryRaw<Array<{ kind: ReceiptKind }>>`
    WITH eligible AS MATERIALIZED (
      SELECT id, kind, digest FROM public.production_receipt_evidence e
      WHERE ${binding(b)} AND ${usable} AND verified_at IS NOT NULL
      FOR UPDATE
    )
    UPDATE public.production_receipt_evidence e SET consumed_at = statement_timestamp()
    FROM eligible WHERE e.id = eligible.id
      AND EXISTS (SELECT 1 FROM eligible)
    RETURNING e.kind`;
  return rows.map((row) => row.kind);
}

// Claim exclusively in SQL before touching Storage. Wait well past the 2-hour
// signed bearer lifetime + possible in-flight upload. A claimed row cannot be
// finalized/consumed and is retried after a crash or uncertain delete outcome.
// Consumed evidence is NEVER automatically deleted (even after hard delete).
export function claimReceiptCleanup(tx: Tx, limit: number) {
  return tx.$queryRaw<ReceiptObject[]>`
    WITH candidates AS (
      SELECT e.id FROM public.production_receipt_evidence e
      WHERE e.consumed_at IS NULL AND e.created_at < statement_timestamp() - INTERVAL '24 hours'
        AND e.retry_cleanup_at <= statement_timestamp()
        AND (e.verified_at IS NULL OR e.discarded_at IS NOT NULL OR NOT EXISTS (
          SELECT 1 FROM public.order_production_cases c JOIN public.orders o ON o.id = c."orderId"
          WHERE c.id = e.case_id AND c."orderId" = e.order_id AND c.cycle = e.cycle
            AND c.version = e.case_version AND o.version = e.order_version
            AND c."closedAt" IS NULL AND c.stage = 'PULLING'
        ))
      ORDER BY e.created_at, e.id LIMIT ${limit} FOR UPDATE OF e SKIP LOCKED
    )
    UPDATE public.production_receipt_evidence e
    SET discarded_at = COALESCE(e.discarded_at, statement_timestamp()),
        retry_cleanup_at = statement_timestamp() + INTERVAL '10 minutes'
    FROM candidates WHERE e.id = candidates.id AND e.consumed_at IS NULL
    RETURNING e.id::text AS "evidenceId", e.order_id AS "orderId", e.case_id AS "caseId",
              e.cycle, e.actor_id AS "actorId", e.kind`;
}

export async function forgetDeletedReceipt(tx: Tx, evidenceId: string) {
  await tx.$executeRaw`DELETE FROM public.production_receipt_evidence
    WHERE id = ${evidenceId}::uuid AND discarded_at IS NOT NULL AND consumed_at IS NULL`;
}
