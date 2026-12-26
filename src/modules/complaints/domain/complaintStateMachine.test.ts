import { describe, expect, it } from "vitest";
import {
  OrderComplaintIssueType,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderStatus,
} from "@prisma/client";
import {
  canAcceptComplaintReview,
  canAutoResolveComplaintByDelivery,
  canCancelComplaint,
  canCreateComplaintOnRootOrder,
  canDecideComplaint,
  canResolveComplaintManually,
  canReturnComplaintToReview,
  canUpdateComplaintContent,
  formatComplaintCode,
  formatComplaintOrderCode,
  isComplaintOrder,
  validateComplaintDecision,
} from "./complaintStateMachine";

describe("complaintStateMachine", () => {
  it("formats complaint and child order codes sequentially", () => {
    expect(formatComplaintCode(1)).toBe("KN1");
    expect(formatComplaintCode(12)).toBe("KN12");
    expect(formatComplaintOrderCode("BH12345", 2)).toBe("BH12345-KN2");
    expect(isComplaintOrder({ parentOrderId: null })).toBe(false);
    expect(isComplaintOrder({ parentOrderId: 99 })).toBe(true);
  });

  it("allows creating complaints only on delivered root orders", () => {
    expect(canCreateComplaintOnRootOrder({ orderStatus: OrderStatus.DELIVERED, parentOrderId: null })).toBe(true);
    expect(canCreateComplaintOnRootOrder({ orderStatus: OrderStatus.DELIVERING, parentOrderId: null })).toBe(false);
    expect(canCreateComplaintOnRootOrder({ orderStatus: OrderStatus.PREPARED, parentOrderId: null })).toBe(false);
    expect(canCreateComplaintOnRootOrder({ orderStatus: OrderStatus.DELIVERED, parentOrderId: 1 })).toBe(false);
  });

  it("allows updating complaint content across open states and locks terminal states", () => {
    expect(canUpdateComplaintContent(OrderComplaintStatus.CREATED)).toBe(true);
    expect(canUpdateComplaintContent(OrderComplaintStatus.INVESTIGATING)).toBe(true);
    expect(canUpdateComplaintContent(OrderComplaintStatus.INFORMED)).toBe(true);
    expect(canUpdateComplaintContent(OrderComplaintStatus.PROCESSING)).toBe(true);
    expect(canUpdateComplaintContent(OrderComplaintStatus.RESOLVED)).toBe(false);
    expect(canUpdateComplaintContent(OrderComplaintStatus.CANCELLED)).toBe(false);
  });

  it("enforces step transitions matching the business diagram", () => {
    expect(canAcceptComplaintReview(OrderComplaintStatus.CREATED)).toBe(true);
    expect(canAcceptComplaintReview(OrderComplaintStatus.INVESTIGATING)).toBe(false);
    expect(canDecideComplaint(OrderComplaintStatus.INVESTIGATING)).toBe(true);
    expect(canDecideComplaint(OrderComplaintStatus.CREATED)).toBe(false);
    expect(canReturnComplaintToReview(OrderComplaintStatus.INFORMED)).toBe(true);
    expect(canReturnComplaintToReview(OrderComplaintStatus.PROCESSING)).toBe(false);
    expect(canResolveComplaintManually(OrderComplaintStatus.INFORMED)).toBe(true);
    expect(canResolveComplaintManually(OrderComplaintStatus.PROCESSING)).toBe(false);
    expect(canAutoResolveComplaintByDelivery(OrderComplaintStatus.PROCESSING)).toBe(true);
    expect(canAutoResolveComplaintByDelivery(OrderComplaintStatus.INFORMED)).toBe(false);
  });

  it("validates the green decision tree combinations", () => {
    expect(validateComplaintDecision({
      verdict: OrderComplaintVerdict.INVALID,
      issueType: null,
      resolution: OrderComplaintResolution.INVALID_NO_ACTION,
    })).toEqual({ ok: true, nextStatus: OrderComplaintStatus.INFORMED, spawnsReplacementOrder: false });

    expect(validateComplaintDecision({
      verdict: OrderComplaintVerdict.INVALID,
      issueType: OrderComplaintIssueType.QUANTITY,
      resolution: OrderComplaintResolution.INVALID_NO_ACTION,
    }).ok).toBe(false);

    expect(validateComplaintDecision({
      verdict: OrderComplaintVerdict.VALID,
      issueType: OrderComplaintIssueType.QUANTITY,
      resolution: OrderComplaintResolution.NO_COMPENSATION,
    })).toEqual({ ok: true, nextStatus: OrderComplaintStatus.INFORMED, spawnsReplacementOrder: false });

    expect(validateComplaintDecision({
      verdict: OrderComplaintVerdict.VALID,
      issueType: OrderComplaintIssueType.QUANTITY,
      resolution: OrderComplaintResolution.COMPENSATE,
    })).toEqual({ ok: true, nextStatus: OrderComplaintStatus.PROCESSING, spawnsReplacementOrder: true });

    expect(validateComplaintDecision({
      verdict: OrderComplaintVerdict.VALID,
      issueType: OrderComplaintIssueType.QUALITY,
      resolution: OrderComplaintResolution.EXCHANGE,
    })).toEqual({ ok: true, nextStatus: OrderComplaintStatus.PROCESSING, spawnsReplacementOrder: true });

    expect(validateComplaintDecision({
      verdict: OrderComplaintVerdict.VALID,
      issueType: OrderComplaintIssueType.QUALITY,
      resolution: OrderComplaintResolution.NO_EXCHANGE,
    })).toEqual({ ok: true, nextStatus: OrderComplaintStatus.INFORMED, spawnsReplacementOrder: false });

    expect(validateComplaintDecision({
      verdict: OrderComplaintVerdict.VALID,
      issueType: OrderComplaintIssueType.QUALITY,
      resolution: OrderComplaintResolution.COMPENSATE,
    }).ok).toBe(false);
  });

  it("locks cancellation on RESOLVED, CANCELLED, and when replacement KN order is DELIVERED", () => {
    expect(canCancelComplaint(OrderComplaintStatus.CREATED, null)).toEqual({ allowed: true });
    expect(canCancelComplaint(OrderComplaintStatus.INVESTIGATING, null)).toEqual({ allowed: true });
    expect(canCancelComplaint(OrderComplaintStatus.INFORMED, null)).toEqual({ allowed: true });
    expect(canCancelComplaint(OrderComplaintStatus.PROCESSING, OrderStatus.PREPARED)).toEqual({ allowed: true });
    expect(canCancelComplaint(OrderComplaintStatus.PROCESSING, OrderStatus.DELIVERING)).toEqual({ allowed: true });
    expect(canCancelComplaint(OrderComplaintStatus.PROCESSING, OrderStatus.DELIVERED).allowed).toBe(false);
    expect(canCancelComplaint(OrderComplaintStatus.RESOLVED, null).allowed).toBe(false);
    expect(canCancelComplaint(OrderComplaintStatus.CANCELLED, null).allowed).toBe(false);
  });
});
