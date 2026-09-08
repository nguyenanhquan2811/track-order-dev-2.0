import { describe, expect, it } from "vitest";
import { PaymentStatus } from "@prisma/client";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { classifyPaymentTransition } from "@/lib/authorization/policies/payment-transition-policy";

describe("classifyPaymentTransition", () => {
  it("classifies both decisions leaving awaiting approval as approval", () => {
    expect(classifyPaymentTransition(PaymentStatus.AWAIT_APPROVAL, PaymentStatus.PAID)).toBe(BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE);
    expect(classifyPaymentTransition(PaymentStatus.AWAIT_APPROVAL, PaymentStatus.NOT_CONFIRMED)).toBe(BUSINESS_ACTIONS.PAYMENT.APPROVAL_DECIDE);
  });
  it("keeps normal payment changes under update", () => {
    expect(classifyPaymentTransition(PaymentStatus.CASH, PaymentStatus.NOT_CONFIRMED)).toBe(BUSINESS_ACTIONS.PAYMENT.STATUS_UPDATE);
  });
});
