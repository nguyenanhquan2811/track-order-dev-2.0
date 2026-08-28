import type { PaymentIntentStatus } from "@prisma/client";

const TRANSITIONS: Record<PaymentIntentStatus, readonly PaymentIntentStatus[]> = {
  ACTIVE: ["PAID", "CANCELLED", "SUPERSEDED"],
  PAID: [],
  CANCELLED: [],
  SUPERSEDED: [],
};

export function getAllowedPaymentIntentTransitions(status: PaymentIntentStatus): readonly PaymentIntentStatus[] {
  return TRANSITIONS[status];
}

export function isValidPaymentIntentTransition(from: PaymentIntentStatus, to: PaymentIntentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isActivePaymentIntent(status: PaymentIntentStatus): boolean {
  return status === "ACTIVE";
}

