import "server-only";

import { prisma } from "@/infrastructure/db";
import { deleteReceiptObject } from "../../../../server/productionReceiptStorage";
import { claimReceiptCleanup, forgetDeletedReceipt } from "./repository";

/** Called only by existing authenticated maintenance, never a Server Action. */
export async function sweepProductionReceiptOrphans(deadlineAt: number) {
  let deleted = 0;
  let deferred = 0;
  // Commit claims before Storage operations; no external I/O inside DB locks.
  if (deadlineAt - Date.now() < 1_000) return { deleted, deferred };
  const rows = await claimReceiptCleanup(prisma, 8);
  for (const row of rows) {
    const remaining = deadlineAt - Date.now();
    if (remaining < 500) { deferred++; continue; }
    try {
      await deleteReceiptObject(row, AbortSignal.timeout(Math.min(remaining, 4_000)));
      await forgetDeletedReceipt(prisma, row.evidenceId);
      deleted++;
    } catch {
      deferred++;
    }
  }
  return { deleted, deferred };
}
