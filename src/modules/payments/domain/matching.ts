import type {
  OrderStatus,
  PaymentIntentStatus,
  PaymentReviewReason,
  PaymentStatus,
} from "@prisma/client";
import { MAX_VND_AMOUNT } from "./amount";

export const PAYMENT_CODE_PATTERN = /^BH[0-9]{3,5}$/;

export interface CanonicalMatchTransaction {
  direction: "IN" | "OUT";
  destinationAccount: string;
  amount: bigint;
  paymentCode: string | null;
  alreadyAllocated: boolean;
  providerVerified: boolean;
}

export interface MatchIntentCandidate {
  id: number;
  status: PaymentIntentStatus;
  accountNumberSnapshot: string;
  expectedAmount: bigint;
  orderStatus: OrderStatus;
  orderPaymentStatus: PaymentStatus;
  hasPriorTransaction: boolean;
}

export interface AutoApprovalPolicy {
  enabled: boolean;
  shadowMode: boolean;
  maxAmount: bigint;
}

export type PaymentMatchDecision =
  | { kind: "AUTO_APPROVE"; intentId: number }
  | { kind: "REVIEW"; reason: PaymentReviewReason; intentId: number | null }
  | { kind: "IGNORE"; reason: PaymentReviewReason };

function review(reason: PaymentReviewReason, intentId: number | null = null): PaymentMatchDecision {
  return { kind: "REVIEW", reason, intentId };
}

export function decidePaymentMatch(
  transaction: CanonicalMatchTransaction,
  candidates: readonly MatchIntentCandidate[],
  policy: AutoApprovalPolicy,
): PaymentMatchDecision {
  if (transaction.direction !== "IN") return { kind: "IGNORE", reason: "OUTBOUND_TRANSACTION" };
  if (!transaction.providerVerified) return review("UNVERIFIED_PROVIDER_EVENT");
  if (transaction.amount <= BigInt(0) || transaction.amount > MAX_VND_AMOUNT) return review("PROCESSING_FAILED");
  if (!transaction.paymentCode || !PAYMENT_CODE_PATTERN.test(transaction.paymentCode)) {
    return review("PAYMENT_CODE_MISSING");
  }
  if (candidates.length === 0) return review("PAYMENT_CODE_UNKNOWN");
  if (candidates.length > 1) return review("AMBIGUOUS_PAYMENT_CODE");

  const intent = candidates[0];
  if (transaction.destinationAccount !== intent.accountNumberSnapshot) {
    return review("DESTINATION_ACCOUNT_MISMATCH", intent.id);
  }
  if (intent.status === "SUPERSEDED") return review("SUPERSEDED_INTENT", intent.id);
  if (intent.status !== "ACTIVE") return review("INTENT_CANCELLED", intent.id);
  if (intent.orderStatus === "CANCELLED") return review("ORDER_CANCELLED", intent.id);
  if (intent.orderPaymentStatus === "PAID") return review("ORDER_ALREADY_PAID", intent.id);
  if (transaction.alreadyAllocated) return review("TRANSACTION_ALREADY_ALLOCATED", intent.id);
  if (intent.hasPriorTransaction) return review("PRIOR_TRANSACTION_FOR_INTENT", intent.id);
  if (transaction.amount < intent.expectedAmount) return review("AMOUNT_UNDERPAID", intent.id);
  if (transaction.amount > intent.expectedAmount) return review("AMOUNT_OVERPAID", intent.id);
  if (transaction.amount > policy.maxAmount) return review("AUTO_APPROVAL_LIMIT_EXCEEDED", intent.id);
  if (!policy.enabled) return review("AUTO_APPROVAL_DISABLED", intent.id);
  if (policy.shadowMode) return review("SHADOW_MODE", intent.id);
  return { kind: "AUTO_APPROVE", intentId: intent.id };
}
