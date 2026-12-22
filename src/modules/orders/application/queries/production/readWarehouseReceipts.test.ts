import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import type { Actor } from "@/modules/authz";
import { getOrderWarehouseReceipts } from "../../../productionQueries";

const mock = vi.hoisted(() => ({
  actor: vi.fn(),
  findFirst: vi.fn(),
  listConsumedReceipts: vi.fn(),
  signReceiptViewUrls: vi.fn(),
}));

vi.mock("@/infrastructure/db", () => ({
  prisma: {
    order: { findFirst: mock.findFirst },
  },
}));
vi.mock("@/modules/authz", () => ({
  requireActor: mock.actor,
}));
vi.mock("../../commands/production/receipt/repository", () => ({
  listConsumedReceipts: mock.listConsumedReceipts,
}));
vi.mock("../../../server/productionReceiptStorage", () => ({
  signReceiptViewUrls: mock.signReceiptViewUrls,
}));

const P = PERMISSIONS.PRODUCTION;
const O = PERMISSIONS.ORDER;
const caseId = "c0000000000000000000000042";
const evidenceGoods = "11111111-1111-4111-8111-111111111111";
const evidenceNote = "22222222-2222-4222-8222-222222222222";
const consumedAt = new Date("2026-12-20T08:30:00.000Z");

const as = (id: number, roleSlug: string, permissions: string[]) =>
  mock.actor.mockResolvedValue({
    id,
    roleSlug,
    permissions,
    isActive: true,
  } satisfies Pick<Actor, "id" | "roleSlug" | "permissions" | "isActive">);

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getOrderWarehouseReceipts", () => {
  it.each([0, -1, Number.NaN, "42"])("returns empty list for invalid orderId %s without querying DB", async (orderId) => {
    as(1, "admin", [P.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
    await expect(getOrderWarehouseReceipts(orderId)).resolves.toEqual([]);
    expect(mock.findFirst).not.toHaveBeenCalled();
    expect(mock.listConsumedReceipts).not.toHaveBeenCalled();
  });

  it("denies roles without production view without querying DB", async () => {
    as(9, "delivery", [O.VIEW, O.VIEW_DETAIL]);
    await expect(getOrderWarehouseReceipts(42)).resolves.toEqual([]);
    as(10, "accountant", [O.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
    await expect(getOrderWarehouseReceipts(42)).resolves.toEqual([]);
    expect(mock.findFirst).not.toHaveBeenCalled();
    expect(mock.listConsumedReceipts).not.toHaveBeenCalled();
  });

  it("returns signed consumed receipt views across closed orders for full-detail production viewers and strips internal fields", async () => {
    as(1, "coordinator", [P.VIEW, O.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
    mock.findFirst.mockResolvedValue({ id: 42, createdById: 2, deliveryPersonId: 9 });
    mock.listConsumedReceipts.mockResolvedValue([
      { evidenceId: evidenceGoods, orderId: 42, caseId, cycle: 2, actorId: 15, kind: "GOODS", consumedAt },
      { evidenceId: evidenceNote, orderId: 42, caseId, cycle: 2, actorId: 15, kind: "DELIVERY_NOTE", consumedAt },
    ]);
    mock.signReceiptViewUrls.mockResolvedValue(["https://signed.example/goods", null]);

    const result = await getOrderWarehouseReceipts(42);

    expect(mock.listConsumedReceipts).toHaveBeenCalledWith(expect.anything(), 42);
    expect(mock.signReceiptViewUrls).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      {
        evidenceId: evidenceGoods,
        kind: "GOODS",
        cycle: 2,
        consumedAt: consumedAt.toISOString(),
        viewUrl: "https://signed.example/goods",
      },
      {
        evidenceId: evidenceNote,
        kind: "DELIVERY_NOTE",
        cycle: 2,
        consumedAt: consumedAt.toISOString(),
        viewUrl: null,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(caseId);
    expect(JSON.stringify(result)).not.toContain("actorId");
  });

  it("skips signing when there are no consumed receipt rows", async () => {
    as(1, "admin", [P.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
    mock.findFirst.mockResolvedValue({ id: 42, createdById: 2, deliveryPersonId: null });
    mock.listConsumedReceipts.mockResolvedValue([]);

    await expect(getOrderWarehouseReceipts(42)).resolves.toEqual([]);
    expect(mock.signReceiptViewUrls).not.toHaveBeenCalled();
  });

  it("returns empty when sales does not own the order or detail access is denied", async () => {
    as(3, "sales", [P.VIEW, O.VIEW, O.VIEW_DETAIL]);
    mock.findFirst.mockResolvedValue(null);
    await expect(getOrderWarehouseReceipts(42)).resolves.toEqual([]);
    expect(mock.listConsumedReceipts).not.toHaveBeenCalled();

    mock.findFirst.mockResolvedValue({ id: 42, createdById: 99, deliveryPersonId: null });
    await expect(getOrderWarehouseReceipts(42)).resolves.toEqual([]);
    expect(mock.listConsumedReceipts).not.toHaveBeenCalled();
  });

  it("scopes stage-limited production viewers to the active case only", async () => {
    as(15, "warehouse", [P.VIEW]);
    mock.findFirst.mockResolvedValue({
      id: 42,
      orderStatus: "WAREHOUSE_RECEIVED",
      createdById: 2,
      deliveryPersonId: null,
      productionCases: [{ id: caseId, orderId: 42, cycle: 1, stage: "WAREHOUSE_RECEIVED", closedAt: null }],
    });
    mock.listConsumedReceipts.mockResolvedValue([
      { evidenceId: evidenceGoods, orderId: 42, caseId, cycle: 1, actorId: 15, kind: "GOODS", consumedAt },
    ]);
    mock.signReceiptViewUrls.mockResolvedValue(["https://signed.example/warehouse"]);

    const result = await getOrderWarehouseReceipts(42);

    expect(mock.listConsumedReceipts).toHaveBeenCalledWith(expect.anything(), 42, { caseId });
    expect(result).toEqual([
      {
        evidenceId: evidenceGoods,
        kind: "GOODS",
        cycle: 1,
        consumedAt: consumedAt.toISOString(),
        viewUrl: "https://signed.example/warehouse",
      },
    ]);
  });

  it("blocks stage-limited viewers outside their allowed production stages", async () => {
    as(15, "warehouse", [P.VIEW]);
    mock.findFirst.mockResolvedValue({
      id: 42,
      orderStatus: "CUT_ORDER_CREATED",
      createdById: 2,
      deliveryPersonId: null,
      productionCases: [{ id: caseId, orderId: 42, cycle: 1, stage: "CUT_ORDER_CREATED", closedAt: null }],
    });

    await expect(getOrderWarehouseReceipts(42)).resolves.toEqual([]);
    expect(mock.listConsumedReceipts).not.toHaveBeenCalled();
  });
});
