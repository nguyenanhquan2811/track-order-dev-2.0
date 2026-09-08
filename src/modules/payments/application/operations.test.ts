import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    order: { findUnique: vi.fn(), findFirst: vi.fn() },
    paymentIntent: { findUnique: vi.fn(), findFirst: vi.fn() },
    paymentAuditEvent: { findFirst: vi.fn(), create: vi.fn() },
    paymentReviewCase: { findUnique: vi.fn(), update: vi.fn() },
    bankTransaction: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    paymentEvidenceSubmission: { count: vi.fn() },
    deliveryPhoto: { count: vi.fn() },
  };
  return {
    tx,
    transaction: vi.fn(),
    requireActor: vi.fn(),
    hasPermission: vi.fn(),
    authorize: vi.fn(),
    publishOrder: vi.fn(),
    publishPublic: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/modules/authz", () => ({
  requireActor: mocks.requireActor,
  hasPermission: mocks.hasPermission,
  buildOrderVisibilityWhere: vi.fn(() => ({})),
}));
vi.mock("@/modules/authz/policies/orderCommands", () => ({ authorizeOrderCommand: mocks.authorize }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: vi.fn() }));
vi.mock("@/modules/orders/application/commands/mutationSupport", () => ({
  publishCommittedOrderMutation: mocks.publishOrder,
}));
vi.mock("../publicRealtime", () => ({ publishCommittedPublicPaymentSignal: mocks.publishPublic }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseAdmin: { storage: { from: vi.fn() } } }));

import {
  approvePaymentManually,
  linkReviewCaseToOrder,
  reconcileBankTransaction,
  rejectPaymentReview,
} from "./operations";

const actor = { id: 7, name: "Kế toán", isActive: true, roleSlug: "accountant", permissions: ["payment:approve", "payment:reconcile", "order:view:entire"] };
const order = {
  id: 10,
  orderCode: "BH12345",
  orderStatus: "PREPARING",
  paymentStatus: "PAID",
  createdById: 2,
  deliveryPersonId: null,
  version: 8,
};

describe("thao tác kế toán thanh toán", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue(actor);
    mocks.hasPermission.mockReturnValue(true);
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
    mocks.tx.$queryRaw.mockResolvedValue([]);
  });

  it("coi lần duyệt lại cùng PaymentIntent đã thanh toán là thành công không thay đổi", async () => {
    mocks.tx.order.findUnique.mockResolvedValue(order);
    mocks.tx.paymentIntent.findUnique.mockResolvedValue({ id: 20, orderId: 10, status: "PAID" });

    await expect(approvePaymentManually({
      orderId: 10,
      paymentIntentId: 20,
      transactionIds: [],
      version: 7,
    })).resolves.toEqual({ success: true, unchanged: true, version: 8 });

    expect(mocks.publishOrder).not.toHaveBeenCalled();
    expect(mocks.publishPublic).not.toHaveBeenCalled();
  });

  it("không cho phân bổ giao dịch chưa được liên kết với đúng intent và đơn", async () => {
    mocks.tx.order.findUnique.mockResolvedValue({ ...order, paymentStatus: "AWAIT_APPROVAL" });
    mocks.tx.paymentIntent.findUnique.mockResolvedValue({
      id: 20,
      orderId: 10,
      status: "ACTIVE",
      expectedAmount: BigInt(500_000),
      providerRequest: null,
    });
    mocks.tx.bankTransaction.findMany.mockResolvedValue([{
      id: BigInt(30),
      direction: "IN",
      amount: BigInt(500_000),
      allocations: [],
      reviewCases: [{ paymentIntentId: 98, orderId: 99 }],
    }]);
    mocks.tx.paymentEvidenceSubmission.count.mockResolvedValue(0);
    mocks.tx.deliveryPhoto.count.mockResolvedValue(0);

    await expect(approvePaymentManually({
      orderId: 10,
      paymentIntentId: 20,
      transactionIds: ["30"],
      version: 8,
    })).rejects.toThrow("chưa được liên kết với yêu cầu thanh toán của đơn hàng này");
  });

  it("coi lần từ chối lại đúng yêu cầu đã có audit là thành công không thay đổi", async () => {
    mocks.tx.order.findUnique.mockResolvedValue({ ...order, paymentStatus: "NOT_CONFIRMED" });
    mocks.tx.paymentIntent.findUnique.mockResolvedValue({ id: 20, orderId: 10, status: "SUPERSEDED" });
    mocks.tx.paymentAuditEvent.findFirst.mockResolvedValue({ id: BigInt(1) });

    await expect(rejectPaymentReview({
      orderId: 10,
      paymentIntentId: 20,
      note: "Ảnh không hợp lệ",
      version: 7,
    })).resolves.toEqual({ success: true, unchanged: true, version: 8 });

    expect(mocks.publishOrder).not.toHaveBeenCalled();
    expect(mocks.publishPublic).not.toHaveBeenCalled();
  });

  it("không tạo thêm audit khi giao dịch đã có cùng kết quả đối soát", async () => {
    mocks.tx.bankTransaction.findUnique.mockResolvedValue({
      id: BigInt(30),
      reconciliationStatus: "RECONCILED",
      allocations: [{ paymentIntent: { order }, paymentIntentId: 20 }],
    });

    await expect(reconcileBankTransaction({
      transactionId: "30",
      status: "RECONCILED",
    })).resolves.toEqual({ success: true });

    expect(mocks.tx.bankTransaction.update).not.toHaveBeenCalled();
    expect(mocks.tx.paymentAuditEvent.create).not.toHaveBeenCalled();
  });

  it("không cho liên kết lại review đã thuộc đơn khác", async () => {
    mocks.tx.order.findFirst.mockResolvedValue({ id: 10 });
    mocks.tx.order.findUnique.mockResolvedValue({ ...order, paymentStatus: "NOT_CONFIRMED" });
    mocks.tx.paymentIntent.findFirst.mockResolvedValue({ id: 20, orderId: 10, status: "ACTIVE" });
    mocks.tx.paymentReviewCase.findUnique.mockResolvedValue({
      id: BigInt(40),
      status: "OPEN",
      orderId: 99,
      paymentIntentId: 98,
    });

    await expect(linkReviewCaseToOrder({
      reviewCaseId: "40",
      orderCode: "BH12345",
      note: "Đối chiếu theo sao kê",
    })).rejects.toThrow("đã được liên kết với một đơn hàng khác");

    expect(mocks.tx.paymentReviewCase.update).not.toHaveBeenCalled();
  });

  it("coi lần liên kết lại cùng review và cùng đơn là thành công không thay đổi", async () => {
    mocks.tx.order.findFirst.mockResolvedValue({ id: 10 });
    mocks.tx.order.findUnique.mockResolvedValue({ ...order, paymentStatus: "AWAIT_APPROVAL" });
    mocks.tx.paymentIntent.findFirst.mockResolvedValue({ id: 20, orderId: 10, status: "ACTIVE" });
    mocks.tx.paymentReviewCase.findUnique.mockResolvedValue({
      id: BigInt(40),
      status: "OPEN",
      orderId: 10,
      paymentIntentId: 20,
    });

    await expect(linkReviewCaseToOrder({
      reviewCaseId: "40",
      orderCode: "BH12345",
      note: "Đối chiếu theo sao kê",
    })).resolves.toEqual({ success: true, unchanged: true, version: 8 });

    expect(mocks.tx.paymentReviewCase.update).not.toHaveBeenCalled();
    expect(mocks.publishOrder).not.toHaveBeenCalled();
    expect(mocks.publishPublic).not.toHaveBeenCalled();
  });
});
