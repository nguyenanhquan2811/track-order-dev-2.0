import type { PaymentIntentStatus } from "@prisma/client";

interface SelectablePaymentIntent {
  status: PaymentIntentStatus;
  accountNumberSnapshot: string;
  expectedAmount: bigint;
}

export function selectPaymentIntentCandidate<T extends SelectablePaymentIntent>(
  candidates: readonly T[],
  transaction: { amount: bigint; destinationAccount: string },
): { candidate: T | null; ambiguous: boolean } {
  const exactSnapshot = candidates.filter((candidate) =>
    candidate.expectedAmount === transaction.amount
    && candidate.accountNumberSnapshot === transaction.destinationAccount,
  );
  const exactActive = exactSnapshot.filter((candidate) => candidate.status === "ACTIVE");
  if (exactActive.length === 1) return { candidate: exactActive[0], ambiguous: false };
  if (exactActive.length > 1) return { candidate: null, ambiguous: true };
  if (exactSnapshot.length === 1) return { candidate: exactSnapshot[0], ambiguous: false };
  if (exactSnapshot.length > 1) return { candidate: null, ambiguous: true };

  const active = candidates.filter((candidate) => candidate.status === "ACTIVE");
  if (active.length === 1) return { candidate: active[0], ambiguous: false };
  if (candidates.length === 1) return { candidate: candidates[0], ambiguous: false };
  return { candidate: null, ambiguous: candidates.length > 1 };
}
