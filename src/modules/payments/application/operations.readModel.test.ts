import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findOrder: vi.fn(),
  requireActor: vi.fn(),
  signUrl: vi.fn(),
}));

vi.mock("@/infrastructure/db", () => ({ prisma: { order: { findFirst: mocks.findOrder } } }));
vi.mock("@/modules/authz", () => ({
  requireActor: mocks.requireActor,
  buildOrderVisibilityWhere: vi.fn(() => ({ createdById: 7 })),
}));
vi.mock("@/lib/supabaseServer", () => ({
  supabaseAdmin: { storage: { from: () => ({ createSignedUrl: mocks.signUrl }) } },
}));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: vi.fn() }));
vi.mock("@/modules/orders/application/commands/mutationSupport", () => ({ publishCommittedOrderMutation: vi.fn() }));
vi.mock("../publicRealtime", () => ({ publishCommittedPublicPaymentSignal: vi.fn() }));

import { getPaymentOperations } from "./operations";

type Selection = { select?: Record<string, boolean | Selection> };

// A DB projection must actually remove omitted fields; unrestricted mocks hide
// accidental omissions from the read model and its permission checks.
function project(value: unknown, query: Selection): unknown {
  if (value === null || !query.select) return value;
  if (Array.isArray(value)) return value.map((entry) => project(entry, query));
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.entries(query.select).flatMap(([key, selected]) => {
    if (!selected) return [];
    if (!(key in record)) throw new Error(`Fixture is missing selected field: ${key}`);
    return [[key, selected === true ? record[key] : project(record[key], selected)]];
  }));
}

const now = new Date("2026-09-20T03:00:00.000Z");
const actor = {
  id: 7, isActive: true, roleSlug: "accountant",
  permissions: ["payment:view", "payment:view:detail", "payment:transaction:view", "payment:approve"],
};
const identifiers = [{ id: BigInt(41), bankTransactionId: BigInt(30), provider: "PAYOS", namespace: "PAYOS_REFERENCE", externalId: "bank-ref", createdAt: now }];
const transaction = {
  id: BigInt(30), direction: "IN", amount: BigInt(500000), occurredAt: now,
  content: "BH12345", bankReference: "bank-ref", providerPaymentId: "provider-1", providerOrderCode: BigInt(42),
  paymentCode: "BH12345", destinationAccount: "123456789", status: "MANUALLY_ALLOCATED",
  reconciliationStatus: "UNRECONCILED", identifiers,
  reconciliationNote: "not needed by this read model", webhookInboxId: BigInt(90),
};
const file = {
  id: BigInt(51), submissionId: BigInt(50), storageBucket: "payment-evidence", storageKey: "proof.jpg",
  mimeType: "image/jpeg", sizeBytes: 1234, sha256: "sha256", retentionStatus: "ACTIVE",
  retentionDeletedAt: null, createdAt: now,
};
const intent = {
  id: 20, publicId: "intent-20", status: "ACTIVE", expectedAmount: BigInt(500000), currency: "VND",
  paymentCode: "BH12345", bankNameSnapshot: "Test Bank", accountNumberSnapshot: "123456789",
  accountNameSnapshot: "Test Company", createdAt: now, paidAt: null,
  providerRequest: {
    status: "READY", providerPaymentId: "provider-1", providerOrderCode: BigInt(42),
    providerStatus: "PENDING", readyAt: now, lastError: null, qrPayload: "unused large QR payload",
  },
  allocations: [{ bankTransactionId: BigInt(30), bankTransaction: transaction }],
  reviewCases: [{ id: BigInt(40), bankTransactionId: BigInt(30), reason: "SHADOW_MODE", createdAt: now, bankTransaction: transaction }],
  evidenceSubmissions: [{ publicId: "submission-50", customerNote: "Đã chuyển tiền", createdAt: now, files: [file] }],
};
const order = {
  id: 10, orderCode: "BH12345", orderStatus: "PREPARING", paymentStatus: "AWAIT_APPROVAL",
  totalAmount: BigInt(500000), version: 8, createdById: 7, deliveryPersonId: null, paymentIntents: [intent],
};

function returnProjectedOrder(value: unknown) {
  mocks.findOrder.mockImplementation(async (query: Selection) => project(value, query));
}

describe("payment operations read model projections", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue(actor);
    mocks.signUrl.mockResolvedValue({ data: { signedUrl: "https://storage.test/proof" }, error: null });
    returnProjectedOrder(order);
  });

  it("preserves the payment panel DTO, deduplicated transactions and evidence with narrow reads", async () => {
    const result = await getPaymentOperations(10);
    expect(result).toEqual({
      order: { id: 10, orderCode: "BH12345", orderStatus: "PREPARING", paymentStatus: "AWAIT_APPROVAL", totalAmount: "500000", version: 8 },
      intent: {
        id: 20, publicId: "intent-20", status: "ACTIVE", expectedAmount: "500000", currency: "VND",
        paymentCode: "BH12345", bankName: "Test Bank", accountNumber: "123456789", accountName: "Test Company",
        createdAt: now.toISOString(), paidAt: null,
        providerRequest: { status: "READY", providerPaymentId: "provider-1", providerOrderCode: "42", providerStatus: "PENDING", readyAt: now.toISOString(), lastError: null },
        transactions: [{
          id: "30", direction: "IN", amount: "500000", occurredAt: now.toISOString(), content: "BH12345",
          bankReference: "bank-ref", providerPaymentId: "provider-1", providerOrderCode: "42", paymentCode: "BH12345",
          destinationAccount: "123456789", status: "MANUALLY_ALLOCATED", reconciliationStatus: "UNRECONCILED", identifiers, allocated: true,
        }],
        reviews: [{ id: "40", transactionId: "30", reason: "SHADOW_MODE", createdAt: now.toISOString() }],
        evidence: [{ id: "submission-50", note: "Đã chuyển tiền", createdAt: now.toISOString(), files: [{ id: "51", mimeType: "image/jpeg", sizeBytes: 1234, url: "https://storage.test/proof" }] }],
      },
      permissions: { canApprove: true, canReconcile: false, canViewRaw: false, canRetryProviderRequest: false },
    });
    const query = mocks.findOrder.mock.calls[0][0];
    expect(query.where).toEqual({ AND: [{ id: 10 }, { createdById: 7 }] });
    expect(query.select.paymentIntents).toMatchObject({
      take: 1,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { allocations: { where: { releasedAt: null } }, reviewCases: { where: { status: "OPEN" } } },
    });
    expect(query.select.paymentIntents.select.providerRequest.select).not.toHaveProperty("qrPayload");
  });

  it("keeps restricted actors from seeing transactions, provider identifiers or evidence", async () => {
    mocks.requireActor.mockResolvedValue({ ...actor, permissions: ["payment:view"] });
    const result = await getPaymentOperations(10);
    expect(result.intent).toMatchObject({
      providerRequest: { status: "READY", providerPaymentId: null, providerOrderCode: null },
      transactions: [], reviews: [], evidence: [],
    });
    expect(mocks.signUrl).not.toHaveBeenCalled();
    expect(result.permissions.canApprove).toBe(false);
  });

  it("preserves legacy orders without a payment intent or amount", async () => {
    returnProjectedOrder({ ...order, totalAmount: null, paymentIntents: [] });
    await expect(getPaymentOperations(10)).resolves.toEqual({
      order: { ...order, totalAmount: null, paymentIntents: undefined },
      intent: null,
      permissions: { canApprove: false, canReconcile: false, canViewRaw: false, canRetryProviderRequest: false },
    });
    expect(mocks.signUrl).not.toHaveBeenCalled();
  });

  it("retains the existing purged-evidence DTO and legacy intent without a provider request", async () => {
    const purgedFile = { ...file, storageKey: null, retentionStatus: "PURGED", retentionDeletedAt: now };
    returnProjectedOrder({ ...order, paymentIntents: [{ ...intent, providerRequest: null, evidenceSubmissions: [{ ...intent.evidenceSubmissions[0], files: [purgedFile] }] }] });
    const result = await getPaymentOperations(10);
    expect(result.intent?.providerRequest).toBeNull();
    expect(result.intent?.evidence[0].files).toEqual([{ ...purgedFile, id: "51", url: null }]);
    expect(mocks.signUrl).not.toHaveBeenCalled();
  });

  it("rejects an actor without payment access before signing evidence", async () => {
    mocks.requireActor.mockResolvedValue({ ...actor, permissions: [] });
    await expect(getPaymentOperations(10)).rejects.toThrow("không có quyền xem thông tin thanh toán");
    expect(mocks.signUrl).not.toHaveBeenCalled();
  });

  it("preserves the missing or invisible order error", async () => {
    mocks.findOrder.mockResolvedValue(null);
    await expect(getPaymentOperations(10)).rejects.toThrow("Không tìm thấy đơn hàng hoặc bạn không có quyền truy cập");
  });

  it("X7: allows RECONCILE-only and non-creator UPDATE retry-only queries while masking restricted fields", async () => {
    mocks.requireActor.mockResolvedValue({ ...actor, id: 99, permissions: ["order:view:entire", "payment:reconcile"] });
    const reconcileOnly = await getPaymentOperations(10);
    expect(reconcileOnly.permissions).toEqual({
      canApprove: false,
      canReconcile: true,
      canViewRaw: false,
      canRetryProviderRequest: false,
    });
    expect(reconcileOnly.intent?.transactions).toEqual([]);

    mocks.requireActor.mockResolvedValue({ ...actor, id: 99, permissions: ["order:view:entire", "payment:update"] });
    const retryOnly = await getPaymentOperations(10);
    expect(retryOnly.permissions).toEqual({
      canApprove: false,
      canReconcile: false,
      canViewRaw: false,
      canRetryProviderRequest: true,
    });
    expect(retryOnly.intent?.providerRequest?.providerPaymentId).toBeNull();
  });
});
