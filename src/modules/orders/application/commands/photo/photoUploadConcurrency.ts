import "server-only";

import type { Prisma } from "@prisma/client";

/**
 * Serialize finalize/discard operations for the same storage objects.
 *
 * Locks are transaction-scoped and paths are sorted so batches cannot deadlock
 * by requesting the same objects in a different order. A hash collision only
 * causes harmless extra serialization.
 */
export async function lockPhotoUploadPaths(
  tx: Prisma.TransactionClient,
  paths: readonly string[],
): Promise<void> {
  const orderedPaths = [...new Set(paths)].sort();
  for (const path of orderedPaths) {
    await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_advisory_xact_lock(hashtextextended(${path}, 0)) IS NULL AS "locked"
    `;
  }
}
