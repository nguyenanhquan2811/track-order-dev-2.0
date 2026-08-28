export interface ManualAllocationItem {
  transactionId: bigint;
  amount: bigint;
  isAvailable: boolean;
}

export type ManualAllocationValidation =
  | { ok: true; total: bigint; requiresMismatchNote: boolean }
  | { ok: false; code: "NO_TRANSACTIONS" | "DUPLICATE_TRANSACTION" | "TRANSACTION_UNAVAILABLE" | "INVALID_AMOUNT" | "NOTE_REQUIRED" };

export function validateManualAllocation(
  items: readonly ManualAllocationItem[],
  expectedAmount: bigint,
  note?: string | null,
): ManualAllocationValidation {
  if (items.length === 0) return { ok: false, code: "NO_TRANSACTIONS" };
  const uniqueIds = new Set(items.map((item) => item.transactionId.toString()));
  if (uniqueIds.size !== items.length) return { ok: false, code: "DUPLICATE_TRANSACTION" };
  if (items.some((item) => !item.isAvailable)) return { ok: false, code: "TRANSACTION_UNAVAILABLE" };
  if (items.some((item) => item.amount <= BigInt(0))) return { ok: false, code: "INVALID_AMOUNT" };
  const total = items.reduce((sum, item) => sum + item.amount, BigInt(0));
  const requiresMismatchNote = total !== expectedAmount;
  if (requiresMismatchNote && !note?.trim()) return { ok: false, code: "NOTE_REQUIRED" };
  return { ok: true, total, requiresMismatchNote };
}
