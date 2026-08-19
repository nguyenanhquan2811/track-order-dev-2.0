/**
 * Pure payment status state machine.
 * No dependencies on auth, DB, or presentation.
 */
import type { PaymentStatus } from '@prisma/client';

const PAYMENT_TRANSITIONS: Record<string, string[]> = {
  NOT_CONFIRMED: ['CASH', 'PAY_LATER', 'DEBT', 'AWAIT_APPROVAL'],
  CASH: ['NOT_CONFIRMED'],
  PAY_LATER: ['AWAIT_APPROVAL', 'DEBT', 'NOT_CONFIRMED'],
  DEBT: ['AWAIT_APPROVAL', 'NOT_CONFIRMED'],
  AWAIT_APPROVAL: ['PAID', 'NOT_CONFIRMED'],
  PAID: [],
};

export function getAllowedPaymentTransitions(
  currentPayment: PaymentStatus,
): PaymentStatus[] {
  return (PAYMENT_TRANSITIONS[currentPayment] ?? []) as PaymentStatus[];
}

export function isValidPaymentTransition(
  from: PaymentStatus,
  to: PaymentStatus,
): boolean {
  return getAllowedPaymentTransitions(from).includes(to);
}

/**
 * Payment approval invariant: only AWAIT_APPROVAL can transition to PAID via approval flow.
 */
export function isPaymentApprovalTransition(
  from: PaymentStatus,
  to: PaymentStatus,
): boolean {
  return from === 'AWAIT_APPROVAL' && to === 'PAID';
}

export function isTerminalPaymentStatus(status: PaymentStatus): boolean {
  return status === 'PAID';
}
