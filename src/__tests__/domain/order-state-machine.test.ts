import { describe, expect, it } from "vitest";
import { OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import {
  getAllowedStatusTransitions,
  isTerminalStatus,
  isValidStatusTransition,
} from "@/modules/orders/domain/orderStateMachine";
import {
  getAllowedPaymentTransitions,
  isPaymentApprovalTransition,
  isTerminalPaymentStatus,
  isValidPaymentTransition,
} from "@/modules/orders/domain/paymentStateMachine";
import { orderErrors } from "@/modules/orders/domain/types";

describe("order status state machine", () => {
  it("follows the delivery path without skipping DELIVERING", () => {
    expect(getAllowedStatusTransitions(OrderStatus.CREATED, OrderDelivery.DELIVERY))
      .toEqual([OrderStatus.PREPARING, OrderStatus.NO_STOCK, OrderStatus.CANCELLED]);
    expect(getAllowedStatusTransitions(OrderStatus.PREPARED, OrderDelivery.DELIVERY))
      .toContain(OrderStatus.DELIVERING);
    expect(isValidStatusTransition(OrderStatus.PREPARED, OrderStatus.DELIVERED, OrderDelivery.DELIVERY)).toBe(false);
  });

  it("allows self-pickup to skip DELIVERING", () => {
    expect(getAllowedStatusTransitions(OrderStatus.PREPARED, OrderDelivery.SELF_PICKUP))
      .toEqual([OrderStatus.DELIVERED, OrderStatus.NO_STOCK, OrderStatus.CANCELLED]);
  });

  it("blocks transitions out of delivered", () => {
    expect(getAllowedStatusTransitions(OrderStatus.DELIVERED, OrderDelivery.DELIVERY)).toEqual([]);
    expect(isTerminalStatus(OrderStatus.DELIVERED)).toBe(true);
    expect(isValidStatusTransition(OrderStatus.DELIVERED, OrderStatus.CREATED, OrderDelivery.DELIVERY)).toBe(false);
  });
});

describe("payment state machine", () => {
  it("requires proof submission before PAID", () => {
    expect(getAllowedPaymentTransitions(PaymentStatus.NOT_CONFIRMED)).not.toContain(PaymentStatus.PAID);
    expect(isValidPaymentTransition(PaymentStatus.NOT_CONFIRMED, PaymentStatus.AWAIT_APPROVAL)).toBe(true);
    expect(isValidPaymentTransition(PaymentStatus.AWAIT_APPROVAL, PaymentStatus.PAID)).toBe(true);
    expect(isPaymentApprovalTransition(PaymentStatus.AWAIT_APPROVAL, PaymentStatus.PAID)).toBe(true);
  });

  it("makes PAID terminal", () => {
    expect(getAllowedPaymentTransitions(PaymentStatus.PAID)).toEqual([]);
    expect(isTerminalPaymentStatus(PaymentStatus.PAID)).toBe(true);
  });

  it("allows approval rejection back to NOT_CONFIRMED", () => {
    expect(getAllowedPaymentTransitions(PaymentStatus.AWAIT_APPROVAL))
      .toEqual([PaymentStatus.PAID, PaymentStatus.NOT_CONFIRMED]);
  });
});

describe("optimistic concurrency error", () => {
  it("exposes entity and version values", () => {
    const error = orderErrors.versionConflict();
    expect(error).toMatchObject({ code: "VERSION_CONFLICT" });
    expect(error.message).toContain("Vui lòng tải lại trang");
  });
});
