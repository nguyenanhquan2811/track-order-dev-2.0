import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";
import type { Actor } from "@/modules/authz";
import {
  canMarkProductionNoStock,
  getProductionCapabilities,
  getProductionDetailForOrder,
  getProductionSuppliers,
} from "../../../productionQueries";

const mock = vi.hoisted(() => ({ actor: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), suppliers: vi.fn() }));
vi.mock("@/infrastructure/db", () => ({ prisma: {
  order: { findMany: mock.findMany, findFirst: mock.findFirst },
  productionSupplier: { findMany: mock.suppliers },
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

const supplier = { id: key(501), name: "NCC 1" };

function order(id: number, createdById: number, stage: string | null, opts: { closed?: boolean; status?: string; nextTrack?: string | null } = {}) {
  const defaultStatus = stage && stage !== "AWAITING_CUT_ORDER" ? stage : "NO_STOCK";
  const nextTrack = opts.nextTrack ?? (stage === "CUTTING" ? "CUTTING" : stage === "PULLING" || stage === "CUT_ORDER_CREATED" ? "PULLING" : null);
  return {
    id, createdById, orderCode: `BH${id}`, version: 7, deliveryPersonId: null,
    orderStatus: opts.status ?? defaultStatus, customerName: "Khách fixture", slaDeadline: new Date(iso),
    productionCases: stage ? [{ id: key(id), orderId: id, cycle: 2, stage, nextTrack, version: 3,
      closedAt: opts.closed ? new Date(iso) : null, cutOrderText: cutText, requestedSlaText: requested,
      supplier: stage === "PULLING" ? supplier : null,
    }] : [],
  };
}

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
    order(53, 9, "CUT_ORDER_CREATED", { nextTrack: "CUTTING" }),
    order(52, 9, "CUT_ORDER_CREATED", { nextTrack: "PULLING" }),
    order(51, 9, "PULLING"),
    order(50, 1, "CUT_ORDER_CREATED", { nextTrack: "PULLING" }),
    order(48, 1, "AWAITING_CUT_ORDER"),
    order(47, 1, null),
    order(46, 1, "CUT_ORDER_CREATED", { closed: true, status: "CANCELLED" }),
    order(45, 1, null, { status: "CREATED" }),
    order(44, 9, null, { status: "CREATED" }),
  ];
  mock.findFirst.mockImplementation(async (args: Prisma.OrderFindFirstArgs) => {
    const row = rows.find((row) => matches(row, args.where as Fields));
    return row ? project(row, args.select as Fields) : null;
  });
});

describe("production read adapters V2", () => {
  it("returns Sales detail with nextTrack, SWITCH_TRACK and verbatim cut order", async () => {
    as(1, "sales", [P.VIEW, P.CREATE_CUT_ORDER, ...broad]);
    await expect(getProductionDetailForOrder(50)).resolves.toEqual({
      orderId: 50, orderCode: "BH50", orderVersion: 7,
      stage: "CUT_ORDER_CREATED", nextTrack: "PULLING",
      case: { caseId: key(50), cycle: 2, caseVersion: 3 },
      allowedActions: ["SWITCH_TRACK"],
      cutOrderText: cutText, requestedSlaText: requested, supplier: null,
    });
    await expect(getProductionDetailForOrder(52)).resolves.toBeNull();
    await expect(getProductionDetailForOrder(46)).resolves.toBeNull();
    await expect(getProductionDetailForOrder(47)).resolves.toMatchObject({ case: null, cutOrderText: null, nextTrack: null, allowedActions: ["CREATE_CUT_ORDER"] });
  });

  it("scopes procurement strictly to CUT_ORDER_CREATED(PULLING) and exposes requestedSlaText", async () => {
    as(31, "procurement", [P.VIEW, P.START_PULLING, O.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
    await expect(getProductionDetailForOrder(53)).resolves.toBeNull();
    await expect(getProductionDetailForOrder(48)).resolves.toBeNull();
    await expect(getProductionDetailForOrder(52)).resolves.toMatchObject({
      stage: "CUT_ORDER_CREATED", nextTrack: "PULLING", cutOrderText: cutText, requestedSlaText: requested,
      allowedActions: ["START_PULLING"],
    });
  });

  it("gives warehouse requestedSlaText and upload/confirm actions at PULLING", async () => {
    as(32, "warehouse", [P.VIEW, P.UPLOAD_RECEIPT, P.CONFIRM_WAREHOUSE_RECEIPT, O.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
    await expect(getProductionDetailForOrder(52)).resolves.toBeNull();
    const detail = await getProductionDetailForOrder(51);
    expect(detail).toMatchObject({
      cutOrderText: cutText, requestedSlaText: requested, nextTrack: "PULLING",
      supplier: { id: supplier.id, name: supplier.name },
      allowedActions: ["UPLOAD_RECEIPT", "CONFIRM_WAREHOUSE_RECEIPT"],
    });
  });

  it("denies broad-only or unauthenticated reads", async () => {
    as(1, "coordinator", broad);
    await expect(getProductionCapabilities()).resolves.toEqual({
      canViewQueue: false,
      canViewSuppliers: false,
      canCreateSupplier: false,
    });
    await expect(getProductionDetailForOrder(50)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(getProductionSuppliers()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    mock.actor.mockRejectedValueOnce(new Error("unauthenticated"));
    await expect(getProductionDetailForOrder(50)).rejects.toThrow("unauthenticated");
    expect(mock.findFirst).not.toHaveBeenCalled();
    expect(mock.suppliers).not.toHaveBeenCalled();
  });

  it("requires fresh supplier read grant and supports paged search plus distinct create capability", async () => {
    as(31, "procurement", [P.VIEW_SUPPLIERS]);
    mock.suppliers.mockResolvedValue([supplier, { id: key(502), name: "NCC 2" }]);
    await expect(getProductionCapabilities()).resolves.toEqual({
      canViewQueue: false,
      canViewSuppliers: true,
      canCreateSupplier: false,
    });
    await expect(getProductionSuppliers({ limit: 1, afterSupplierId: key(500), search: " NCC " })).resolves.toEqual({
      items: [{ id: supplier.id, name: supplier.name }],
      nextAfterSupplierId: supplier.id,
    });
    expect(mock.suppliers).toHaveBeenCalledWith({
      where: { id: { gt: key(500) }, name: { contains: "NCC", mode: "insensitive" } },
      select: { id: true, name: true },
      orderBy: { id: "asc" },
      take: 2,
    });
    as(31, "procurement", [P.CREATE_SUPPLIER]);
    await expect(getProductionCapabilities()).resolves.toMatchObject({
      canViewSuppliers: false,
      canCreateSupplier: true,
    });
    await expect(getProductionSuppliers()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("reports canMarkProductionNoStock only with exact grant and scoped CREATED order", async () => {
    as(1, "coordinator", [O.VIEW_DETAIL, P.MARK_NO_STOCK]);
    await expect(canMarkProductionNoStock(45)).resolves.toBe(true);
    await expect(canMarkProductionNoStock(44)).resolves.toBe(false);
    await expect(canMarkProductionNoStock(50)).resolves.toBe(false);
    as(1, "coordinator", broad);
    await expect(canMarkProductionNoStock(45)).resolves.toBe(false);
  });
});
