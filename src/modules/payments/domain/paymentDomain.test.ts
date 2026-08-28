import { describe, expect, it } from "vitest";
import {
  OrderStatus,
  PaymentIntentStatus,
  PaymentStatus,
} from "@prisma/client";
import { buildVietQrQuickLink } from "../qr/vietQr";
import { selectPaymentIntentCandidate } from "./candidateSelection";
import { parseVndAmount, serializeVndAmount, vndAmountStringSchema } from "./amount";
import { validateManualAllocation } from "./manualAllocation";
import {
  decidePaymentMatch,
  type AutoApprovalPolicy,
  type CanonicalMatchTransaction,
  type MatchIntentCandidate,
} from "./matching";
import { getAllowedPaymentIntentTransitions, isValidPaymentIntentTransition } from "./paymentIntentStateMachine";

const transaction: CanonicalMatchTransaction = {
  direction: "IN",
  destinationAccount: "1017588888",
  amount: BigInt(100_000_000),
  paymentCode: "BH12345",
  alreadyAllocated: false,
  providerVerified: true,
};

const intent: MatchIntentCandidate = {
  id: 8,
  status: PaymentIntentStatus.ACTIVE,
  accountNumberSnapshot: "1017588888",
  expectedAmount: BigInt(100_000_000),
  orderStatus: OrderStatus.CREATED,
  orderPaymentStatus: PaymentStatus.NOT_CONFIRMED,
  hasPriorTransaction: false,
};

const policy: AutoApprovalPolicy = {
  enabled: true,
  shadowMode: false,
  maxAmount: BigInt(150_000_000),
};

describe("VND amount boundary", () => {
  it("accepts decimal strings only and serializes bigint without leaking bigint", () => {
    expect(parseVndAmount("50000000")).toBe(BigInt(50_000_000));
    expect(serializeVndAmount(BigInt(50_000_000))).toBe("50000000");
    expect(vndAmountStringSchema.safeParse(50_000_000).success).toBe(false);
    expect(vndAmountStringSchema.safeParse("050000000").success).toBe(false);
  });

  it("enforces the 13 digit bound", () => {
    expect(vndAmountStringSchema.safeParse("9999999999999").success).toBe(true);
    expect(vndAmountStringSchema.safeParse("10000000000000").success).toBe(false);
    expect(vndAmountStringSchema.safeParse("0").success).toBe(false);
  });
});

describe("payment intent lifecycle", () => {
  it("allows closing an active intent and makes closed states terminal", () => {
    expect(getAllowedPaymentIntentTransitions(PaymentIntentStatus.ACTIVE)).toEqual([
      PaymentIntentStatus.PAID,
      PaymentIntentStatus.CANCELLED,
      PaymentIntentStatus.SUPERSEDED,
    ]);
    expect(isValidPaymentIntentTransition(PaymentIntentStatus.PAID, PaymentIntentStatus.ACTIVE)).toBe(false);
  });
});

describe("exact payment matcher", () => {
  it("auto-approves only the single exact candidate", () => {
    expect(decidePaymentMatch(transaction, [intent], policy)).toEqual({ kind: "AUTO_APPROVE", intentId: 8 });
  });

  it.each([
    ["missing code", { ...transaction, paymentCode: null }, [], "PAYMENT_CODE_MISSING"],
    ["unknown code", transaction, [], "PAYMENT_CODE_UNKNOWN"],
    ["ambiguous code", transaction, [intent, { ...intent, id: 9 }], "AMBIGUOUS_PAYMENT_CODE"],
    ["wrong account", { ...transaction, destinationAccount: "000" }, [intent], "DESTINATION_ACCOUNT_MISMATCH"],
    ["underpaid", { ...transaction, amount: BigInt(40_000_000) }, [intent], "AMOUNT_UNDERPAID"],
    ["overpaid", { ...transaction, amount: BigInt(110_000_000) }, [intent], "AMOUNT_OVERPAID"],
    ["allocated", { ...transaction, alreadyAllocated: true }, [intent], "TRANSACTION_ALREADY_ALLOCATED"],
    ["prior transaction", transaction, [{ ...intent, hasPriorTransaction: true }], "PRIOR_TRANSACTION_FOR_INTENT"],
    ["superseded", transaction, [{ ...intent, status: PaymentIntentStatus.SUPERSEDED }], "SUPERSEDED_INTENT"],
    ["cancelled order", transaction, [{ ...intent, orderStatus: OrderStatus.CANCELLED }], "ORDER_CANCELLED"],
    ["paid order", transaction, [{ ...intent, orderPaymentStatus: PaymentStatus.PAID }], "ORDER_ALREADY_PAID"],
  ] as const)("routes %s to review", (_label, candidateTransaction, candidates, reason) => {
    expect(decidePaymentMatch(candidateTransaction, candidates, policy)).toMatchObject({ kind: "REVIEW", reason });
  });

  it("never auto-approves above threshold, when disabled, or in shadow mode", () => {
    expect(decidePaymentMatch(transaction, [intent], { ...policy, maxAmount: BigInt(50_000_000) }))
      .toMatchObject({ reason: "AUTO_APPROVAL_LIMIT_EXCEEDED" });
    expect(decidePaymentMatch(transaction, [intent], { ...policy, enabled: false }))
      .toMatchObject({ reason: "AUTO_APPROVAL_DISABLED" });
    expect(decidePaymentMatch(transaction, [intent], { ...policy, shadowMode: true }))
      .toMatchObject({ reason: "SHADOW_MODE" });
  });

  it("does not treat raw content as a payment code", () => {
    const contentOnly = { ...transaction, paymentCode: null };
    expect(decidePaymentMatch(contentOnly, [intent], policy)).toMatchObject({ reason: "PAYMENT_CODE_MISSING" });
  });
});

describe("chọn PaymentIntent sau khi xoay vòng", () => {
  it("ưu tiên intent đang hoạt động khi intent cũ có cùng số tiền và tài khoản", () => {
    const oldIntent = {
      id: 1,
      status: PaymentIntentStatus.SUPERSEDED,
      accountNumberSnapshot: "1017588888",
      expectedAmount: BigInt(100_000_000),
    };
    const activeIntent = { ...oldIntent, id: 2, status: PaymentIntentStatus.ACTIVE };

    expect(selectPaymentIntentCandidate([oldIntent, activeIntent], transaction)).toEqual({
      candidate: activeIntent,
      ambiguous: false,
    });
  });

  it("vẫn fail-safe khi có nhiều intent hoạt động cùng khớp tuyệt đối", () => {
    const first = {
      id: 1,
      status: PaymentIntentStatus.ACTIVE,
      accountNumberSnapshot: "1017588888",
      expectedAmount: BigInt(100_000_000),
    };
    expect(selectPaymentIntentCandidate([first, { ...first, id: 2 }], transaction)).toEqual({
      candidate: null,
      ambiguous: true,
    });
  });
});

describe("manual allocation", () => {
  it("allows an atomic 40 + 60 split for a 100 million intent", () => {
    expect(validateManualAllocation([
      { transactionId: BigInt(1), amount: BigInt(40_000_000), isAvailable: true },
      { transactionId: BigInt(2), amount: BigInt(60_000_000), isAvailable: true },
    ], BigInt(100_000_000))).toEqual({
      ok: true,
      total: BigInt(100_000_000),
      requiresMismatchNote: false,
    });
  });

  it("requires a note when accounting approves a mismatched total", () => {
    const items = [{ transactionId: BigInt(1), amount: BigInt(90_000_000), isAvailable: true }];
    expect(validateManualAllocation(items, BigInt(100_000_000))).toEqual({ ok: false, code: "NOTE_REQUIRED" });
    expect(validateManualAllocation(items, BigInt(100_000_000), "Chấp nhận chênh lệch"))
      .toMatchObject({ ok: true, requiresMismatchNote: true });
  });
});

describe("VietQR Quick Link", () => {
  it("is deterministic and safely escapes query data", () => {
    const link = buildVietQrQuickLink({
      bankBin: "970436",
      accountNumber: "1017588888",
      accountName: "CONG TY A & B",
      expectedAmount: "50000000",
      paymentCode: "BH12345",
    }, "compact2");
    const url = new URL(link);
    expect(url.origin).toBe("https://img.vietqr.io");
    expect(url.pathname).toBe("/image/970436-1017588888-compact2.png");
    expect(url.searchParams.get("amount")).toBe("50000000");
    expect(url.searchParams.get("addInfo")).toBe("BH12345");
    expect(url.searchParams.get("accountName")).toBe("CONG TY A & B");
  });

  it("keeps using the supplied intent snapshot", () => {
    const oldIntent = buildVietQrQuickLink({
      bankBin: "970436",
      accountNumber: "111111",
      accountName: "OLD ACCOUNT",
      expectedAmount: "100000",
      paymentCode: "BH999",
    });
    expect(oldIntent).toContain("970436-111111-compact2.png");
    expect(oldIntent).not.toContain("NEW");
  });
});
