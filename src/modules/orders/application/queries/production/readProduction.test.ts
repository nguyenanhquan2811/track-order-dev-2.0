import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";
import type { Actor } from "@/modules/authz";
import {
  canMarkProductionNoStock, getProductionCapabilities, getProductionCaseDetail,
  getOrderProductionHistory, getProductionDetailForOrder, getProductionQueue, getProductionSuppliers,
} from "../../../productionQueries";

const mock = vi.hoisted(() => ({ actor: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), suppliers: vi.fn() }));
vi.mock("@/infrastructure/db", () => ({ prisma: {
  order: { findMany: mock.findMany, findFirst: mock.findFirst }, productionSupplier: { findMany: mock.suppliers },
} }));
vi.mock("@/modules/authz", () => ({ requireActor: mock.actor, AuthorizationError: class extends Error {
  constructor(message: string, readonly code: string) { super(message); }
} }));

const P = PERMISSIONS.PRODUCTION;
const O = PERMISSIONS.ORDER;
const broad = [O.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE, O.UPDATE_INFOR];
const as = (id: number, roleSlug: string, permissions: string[]) => mock.actor.mockResolvedValue({
  id, roleSlug, permissions, isActive: true,
} satisfies Pick<Actor, "id" | "roleSlug" | "permissions" | "isActive">);
const key = (id: number) => `c${String(id).padStart(24, "0")}`;
const iso = "2026-12-10T01:00:00.000Z";
const cutText = " C150-65x86(HN)(BB) - 2R\nF kem 100-65x86-3.2 RAM \n";
const requested = "  trước 8h  ";
const supplier = { id: key(501), name: "NCC 1", extraPrivateField: "hidden" };

const recordedEvent = {
  id: key(777), version: 3, action: "START_PULLING", fromStage: "SUPPLIER_ORDERED", toStage: "PULLING",
  createdAt: new Date(iso), actorId: 31, actor: { name: "Thu mua fixture", phone_number: "internal-phone" },
  storageToken: "internal-ref", supplierName: "internal-supplier",
};

function order(id: number, createdById: number, stage: string | null, opts: { closed?: boolean; status?: string } = {}) {
  const defaultStatus = stage && stage !== "AWAITING_CUT_ORDER" ? stage : "NO_STOCK";
  return {
    id, createdById, orderCode: `BH${id}`, version: 7, deliveryPersonId: null,
    orderStatus: opts.status ?? defaultStatus, customerName: "Khách fixture", slaDeadline: new Date(iso),
    deliveryAddress: "private-address", paymentStatus: "private-payment", photos: [{ url: "private-photo" }],
    productionCases: stage ? [{ id: key(id), orderId: id, cycle: 2, stage, version: 3,
      closedAt: opts.closed ? new Date(iso) : null, cutOrderText: cutText, requestedSlaText: requested, supplier,
      events: stage === "PULLING" ? [recordedEvent] : opts.closed ? [{ ...recordedEvent, action: "CLOSE_CASE", fromStage: stage, toStage: null }] : [],
    }] : [],
  };
}

// Small Prisma-shaped fixture. It evaluates only the predicates used by the
// adapter and projects its select; no live query or inference from post-filtered rows.
type Fields = Record<string, unknown>;
function matches(row: Fields, where: Fields): boolean {
  return Object.entries(where).every(([field, value]) => {
    if (field === "AND" || field === "OR") {
      const terms = value as Fields[];
      return field === "AND" ? terms.every((term) => matches(row, term)) : terms.some((term) => matches(row, term));
    }
    if (!value || typeof value !== "object") return row[field] === value;
    const filter = value as Fields;
    if (field === "productionCases") {
      const cases = row[field] as Fields[];
      if (filter.some) return cases.some((entry) => matches(entry, filter.some as Fields));
      if (filter.none) return !cases.some((entry) => matches(entry, filter.none as Fields));
    }
    const actual = row[field] as number;
    if ("gt" in filter) return actual > (filter.gt as number);
    if ("lt" in filter) return actual < (filter.lt as number);
    if ("in" in filter) return (filter.in as unknown[]).includes(actual);
    if ("notIn" in filter) return !(filter.notIn as unknown[]).includes(actual);
    throw new Error(`Unsupported fixture predicate: ${field}`);
  });
}
function project(row: Fields, select: Fields): Fields {
  return Object.fromEntries(Object.entries(select).filter(([, field]) => Boolean(field)).map(([key, selection]) => {
    if (selection === true) return [key, row[key]];
    const nested = selection as { where?: Fields; take?: number; select: Fields };
    const value = row[key];
    if (Array.isArray(value)) return [key, value.filter((entry) => matches(entry, nested.where ?? {}))
      .slice(0, nested.take).map((entry) => project(entry, nested.select))];
    return [key, value == null ? null : project(value as Fields, nested.select)];
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  const rows = [
    order(52, 9, "CUT_ORDER_CREATED"), order(51, 9, "PULLING"), order(50, 1, "CUT_ORDER_CREATED"),
    order(49, 1, "PULLING"), order(48, 1, "AWAITING_CUT_ORDER"), order(47, 1, null),
    order(46, 1, "CUT_ORDER_CREATED", { closed: true, status: "CANCELLED" }),
    order(45, 1, null, { status: "CREATED" }), order(44, 9, null, { status: "CREATED" }),
  ];
  mock.findMany.mockImplementation(async (args: Prisma.OrderFindManyArgs) => rows
    .filter((row) => matches(row, args.where as Fields))
    .sort((a, b) => (a.id - b.id) * ((args.orderBy as Prisma.OrderOrderByWithRelationInput).id === "desc" ? -1 : 1))
    .slice(0, args.take)
    .map((row) => project(row, args.select as Fields)));
  mock.findFirst.mockImplementation(async (args: Prisma.OrderFindFirstArgs) => {
    const row = rows.find((row) => matches(row, args.where as Fields));
    return row ? project(row, args.select as Fields) : null;
  });
});

describe("production read adapters", () => {
  it("queries own Sales scope before keyset pagination, despite broad order grants and newer rows of another owner", async () => {
    as(1, "sales", [P.VIEW, P.CREATE_CUT_ORDER, ...broad]);
    const first = await getProductionQueue({ limit: 1 });
    expect(first).toEqual({ items: [{ orderId: 50, orderCode: "BH50", orderVersion: 7,
      stage: "CUT_ORDER_CREATED", case: { caseId: key(50), cycle: 2, caseVersion: 3 }, allowedActions: [] }], nextBeforeOrderId: 50 });
    const next = await getProductionQueue({ limit: 2, beforeOrderId: first.nextBeforeOrderId! });
    expect(next.items.map((row) => row.orderId)).toEqual([49, 48]);
    expect(next.items[1]?.allowedActions).toEqual(["CREATE_CUT_ORDER"]);
    const last = await getProductionQueue({ beforeOrderId: next.nextBeforeOrderId! });
    expect(last.items).toEqual([{ orderId: 47, orderCode: "BH47", orderVersion: 7,
      stage: "AWAITING_CUT_ORDER", case: null, allowedActions: ["CREATE_CUT_ORDER"] }]);
    expect(last.nextBeforeOrderId).toBeNull();
    expect(mock.actor).toHaveBeenCalledTimes(3);
  });

  it("returns scoped Sales detail including verbatim text and original SLA, not ownership, payment or delivery data", async () => {
    as(1, "sales", [P.VIEW, P.CREATE_CUT_ORDER, ...broad]);
    await expect(getProductionCaseDetail(key(50))).resolves.toEqual({ orderId: 50, orderCode: "BH50", orderVersion: 7,
      stage: "CUT_ORDER_CREATED", case: { caseId: key(50), cycle: 2, caseVersion: 3 }, allowedActions: [],
      cutOrderText: cutText, requestedSlaText: requested, supplier: null,
      salesOrder: { customerName: "Khách fixture", originalSlaDeadline: iso }, history: [] });
    await expect(getProductionCaseDetail(key(52))).resolves.toBeNull();
    await expect(getProductionDetailForOrder(52)).resolves.toBeNull();
    await expect(getProductionCaseDetail(key(46))).resolves.toBeNull();
    await expect(getProductionDetailForOrder(46)).resolves.toBeNull();
    await expect(getProductionDetailForOrder(47)).resolves.toMatchObject({ case: null, cutOrderText: null });
    await expect(getProductionCaseDetail("not-a-case-id")).resolves.toBeNull();
    expect(mock.findFirst).toHaveBeenCalledTimes(6);
  });

  it("applies procurement stage scope and exposes supplier only with the catalog capability", async () => {
    as(31, "procurement", [P.VIEW, P.CONFIRM_SUPPLIER_ORDER, P.VIEW_SUPPLIERS]);
    expect((await getProductionQueue()).items.map((row) => row.orderId)).toEqual([52, 51, 50, 49]);
    await expect(getProductionCaseDetail(key(48))).resolves.toBeNull();
    await expect(getProductionDetailForOrder(47)).resolves.toBeNull();
    await expect(getProductionCaseDetail(key(52))).resolves.toMatchObject({
      salesOrder: null, supplier: { id: supplier.id, name: supplier.name }, allowedActions: ["CONFIRM_SUPPLIER_ORDER"],
    });
    const args = mock.findFirst.mock.lastCall?.[0] as Prisma.OrderFindFirstArgs;
    expect(args.select).toMatchObject({ customerName: false, slaDeadline: false });
    expect(args.select).not.toHaveProperty("paymentStatus");
    expect(args.select).not.toHaveProperty("photos");
    as(31, "procurement", [P.VIEW]);
    await expect(getProductionCaseDetail(key(52))).resolves.toMatchObject({ supplier: null, allowedActions: [] });
  });

  it("warehouse begins at pulling and gets only warehouse-relevant work data", async () => {
    as(32, "warehouse", [P.VIEW, P.UPLOAD_RECEIPT, P.CONFIRM_WAREHOUSE_RECEIPT, ...broad]);
    expect((await getProductionQueue()).items.map((row) => row.orderId)).toEqual([51, 49]);
    await expect(getProductionCaseDetail(key(52))).resolves.toBeNull();
    await expect(getProductionCaseDetail(key(51))).resolves.toMatchObject({
      cutOrderText: cutText, requestedSlaText: null, salesOrder: null, supplier: null,
      allowedActions: ["UPLOAD_RECEIPT", "CONFIRM_WAREHOUSE_RECEIPT"],
    });
  });

  it("projects only timeline fields on a scoped case, never actor contacts or supplier/storage details", async () => {
    as(32, "warehouse", [P.VIEW, P.UPLOAD_RECEIPT, ...broad]);
    const result = await getProductionCaseDetail(key(51));
    expect(result?.history).toEqual([{
      id: recordedEvent.id, version: 3, cycle: 2, action: "START_PULLING", fromStage: "SUPPLIER_ORDERED", toStage: "PULLING",
      createdAt: new Date(iso), actorId: 31, actorName: "Thu mua fixture",
    }]);
    expect(JSON.stringify(result?.history)).not.toContain("internal-");
    await expect(getOrderProductionHistory(51)).resolves.toBeNull();
    expect(mock.findFirst).toHaveBeenCalledOnce();
  });

  it("retains a closed round for an authorized order reader, not for other owners or non-production viewers", async () => {
    as(1, "sales", [P.VIEW, ...broad]);
    await expect(getOrderProductionHistory(46)).resolves.toMatchObject([{ action: "CLOSE_CASE", cycle: 2, actorName: "Thu mua fixture" }]);
    await expect(getOrderProductionHistory(51)).resolves.toBeNull();
    await expect(getOrderProductionHistory(45)).resolves.toBeNull();
    await expect(getProductionCaseDetail(key(46))).resolves.toBeNull();
    as(1, "sales", broad);
    await expect(getOrderProductionHistory(46)).resolves.toBeNull();
  });

  it("denies broad-only or unauthenticated reads without touching production data", async () => {
    as(1, "coordinator", broad);
    await expect(getProductionCapabilities()).resolves.toEqual({ canViewQueue: false, canViewSuppliers: false, canCreateSupplier: false });
    await expect(getProductionQueue()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(getProductionCaseDetail(key(50))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(getProductionDetailForOrder(50)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(getProductionSuppliers()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    mock.actor.mockRejectedValueOnce(new Error("unauthenticated"));
    await expect(getProductionQueue()).rejects.toThrow("unauthenticated");
    expect(mock.findMany).not.toHaveBeenCalled();
    expect(mock.findFirst).not.toHaveBeenCalled();
    expect(mock.suppliers).not.toHaveBeenCalled();
  });

  it("can distinguish empty queues and never pages with an oversized limit", async () => {
    as(99, "sales", [P.VIEW]);
    await expect(getProductionQueue()).resolves.toEqual({ items: [], nextBeforeOrderId: null });
    await expect(getProductionQueue({ limit: 51 })).rejects.toThrow();
    expect(mock.findMany).toHaveBeenCalledTimes(1);
  });

  it("requires fresh supplier read grant and exposes paged choices plus separate creation capability", async () => {
    as(31, "procurement", [P.VIEW_SUPPLIERS]);
    mock.suppliers.mockResolvedValue([supplier, { id: key(502), name: "NCC 2" }]);
    await expect(getProductionCapabilities()).resolves.toEqual({ canViewQueue: false, canViewSuppliers: true, canCreateSupplier: false });
    await expect(getProductionSuppliers({ limit: 1, afterSupplierId: key(500), search: " NCC " })).resolves.toEqual({
      items: [{ id: supplier.id, name: supplier.name }], nextAfterSupplierId: supplier.id,
    });
    expect(mock.suppliers).toHaveBeenCalledWith({ where: { id: { gt: key(500) }, name: { contains: "NCC", mode: "insensitive" } },
      select: { id: true, name: true }, orderBy: { id: "asc" }, take: 2 });
    as(31, "procurement", [P.CREATE_SUPPLIER]);
    await expect(getProductionCapabilities()).resolves.toMatchObject({ canViewSuppliers: false, canCreateSupplier: true });
    await expect(getProductionSuppliers()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("reports the legacy-entry capability only with exact mark grant and scoped CREATED order", async () => {
    as(1, "coordinator", [O.VIEW_DETAIL, P.MARK_NO_STOCK]);
    await expect(canMarkProductionNoStock(45)).resolves.toBe(true);
    await expect(canMarkProductionNoStock(44)).resolves.toBe(false);
    await expect(canMarkProductionNoStock(50)).resolves.toBe(false);
    as(1, "coordinator", broad);
    await expect(canMarkProductionNoStock(45)).resolves.toBe(false);
  });
});
