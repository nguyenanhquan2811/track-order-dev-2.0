import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType, type OrderProductionCase, type Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import type { Actor } from "@/modules/authz/domain/actor";
import { NOTIFICATION_EVENT_CODES as E } from "@/modules/notifications/catalog";
import { advanceProductionAction, createProductionSupplierAction } from "../../../productionActions";
import { transitionOrderStatusCommand } from "../transitionOrderStatus";
import { advanceProductionCommand } from "./commands";
import type { ProductionAdvanceInput } from "./input";

const mock = vi.hoisted(() => ({
  transaction: vi.fn(), actor: vi.fn(), publish: vi.fn(), prepare: vi.fn(),
  createSupplier: vi.fn(), logError: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mock.transaction, productionSupplier: { create: mock.createSupplier } } }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: mock.logError, info: vi.fn() } }));
vi.mock("@/modules/authz", () => ({ requireActor: mock.actor, AuthorizationError: class extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }));
vi.mock("../mutationSupport", () => ({ publishCommittedOrderMutation: mock.publish }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: mock.prepare }));
vi.mock("@/modules/payments/application/intentLifecycle", () => ({ closeActivePaymentIntent: vi.fn(), createPaymentIntent: vi.fn(), PaymentConfigurationError: class extends Error {} }));
vi.mock("@/modules/payments/publicRealtime", () => ({ publishCommittedPublicPaymentSignal: vi.fn() }));

const P = PERMISSIONS.PRODUCTION;
const O = PERMISSIONS.ORDER;
const actor = (id: number, roleSlug: string, permissions: string[]): Actor => ({ id, name: roleSlug, roleSlug, permissions, isActive: true, roleId: 1, phone: "" });
const coordinator = actor(1, "coordinator", [P.VIEW, P.MARK_NO_STOCK, P.CONFIRM_STOCK_READY, O.VIEW_DETAIL, O.VIEW_ENTIRE, O.UPDATE_STATUS, O.UPDATE_INFOR, O.UPDATE_DELIVERY, O.CANCEL, O.REOPEN]);
const sales = actor(2, "sales", [P.VIEW, P.CREATE_CUT_ORDER]);
const procurement = actor(3, "procurement", [P.VIEW, P.CREATE_SUPPLIER, P.CONFIRM_SUPPLIER_ORDER, P.START_PULLING]);
const warehouse = actor(4, "warehouse", [P.VIEW, P.CONFIRM_WAREHOUSE_RECEIPT]);
const driver = actor(5, "shipper", [O.UPDATE_STATUS, O.UPDATE_DELIVERY]);
const id = (index: number) => `c${String(index).padStart(24, "0")}`;
const text = "  C150-65x86(HN)(BB) - 2R\nF kem 100-65x86-3.2 RAM\n";
const requestedSlaText = "  trước 8h sáng mai \n";
const startOrder = () => ({
  id: 41, orderCode: "BH12345", version: 10, createdById: sales.id, deliveryPersonId: driver.id,
  orderStatus: OrderStatus.CREATED as OrderStatus, orderDelivery: OrderDelivery.DELIVERY as OrderDelivery,
  paymentStatus: PaymentStatus.CASH, totalAmount: null, deliveredAt: null as Date | null,
  slaDeadline: new Date("2026-12-12T08:00:00+07:00"), deliveryAddress: "Địa chỉ fixture", vehicleInfo: "Xe fixture",
});
const initial = () => ({
  order: startOrder(), cases: [] as OrderProductionCase[], suppliers: [{ id: id(50), name: "NCC có sẵn" }],
  events: [] as Prisma.OrderProductionEventUncheckedCreateInput[], statusLogs: [] as Prisma.OrderStatusLogUncheckedCreateInput[],
  photos: [] as PhotoType[], expiredTracking: false, appliedOrderCas: 0,
});

// Deterministic transactional fixture: isolates external systems, tracks real CAS predicates,
// serializes like the Order row lock, and persists a private draft only after callback success.
let db: ReturnType<typeof initial>;
let failAudit: boolean;
let failCaseCas: boolean;
let failOrderCas: boolean;
let sequence: Promise<unknown>;
let attempts: string[];

function txFor(draft: ReturnType<typeof initial>) {
  return {
    $queryRaw: async (query: TemplateStringsArray, orderId: number) => {
      expect(query.join("?")).toContain("FOR UPDATE");
      return orderId === draft.order.id ? [{ id: orderId }] : [];
    },
    order: {
      findUnique: async ({ where }: { where: { id: number } }) => where.id === draft.order.id ? structuredClone(draft.order) : null,
      updateMany: async ({ where, data }: { where: { id: number; version: number }; data: Partial<Omit<ReturnType<typeof startOrder>, "version">> & { version: { increment: number } } }) => {
        attempts.push("orderCAS");
        if (failOrderCas || where.id !== draft.order.id || where.version !== draft.order.version) return { count: 0 };
        const { version, ...fields } = data;
        Object.assign(draft.order, fields, { version: where.version + version.increment });
        draft.appliedOrderCas++;
        return { count: 1 };
      },
    },
    orderProductionCase: {
      findFirst: async ({ where, orderBy }: { where: { orderId: number; closedAt?: null }; orderBy?: { cycle: "desc" } }) => {
        const matches = draft.cases.filter((row) => row.orderId === where.orderId && (where.closedAt === undefined || row.closedAt === null));
        const found = orderBy ? matches.sort((a, b) => b.cycle - a.cycle)[0] : matches[0];
        return found ? structuredClone(found) : null;
      },
      create: async ({ data }: { data: Prisma.OrderProductionCaseUncheckedCreateInput }) => {
        attempts.push("caseCreate");
        if (draft.cases.some((row) => row.orderId === data.orderId && (row.closedAt === null || row.cycle === data.cycle))) throw new Error("fixture uniqueness");
        const row: OrderProductionCase = {
          id: id(data.cycle), orderId: data.orderId, cycle: data.cycle, stage: data.stage,
          closedAt: data.closedAt ? new Date(data.closedAt) : null,
          cutOrderText: data.cutOrderText ?? null, requestedSlaText: data.requestedSlaText ?? null,
          supplierId: data.supplierId ?? null, version: data.version ?? 0, createdAt: new Date(), updatedAt: new Date(),
        };
        draft.cases.push(row);
        return structuredClone(row);
      },
      updateMany: async ({ where, data }: { where: Partial<OrderProductionCase>; data: Partial<Omit<OrderProductionCase, "version">> & { version: { increment: number } } }) => {
        attempts.push("caseCAS");
        const row = draft.cases.find((row) => Object.entries(where).every(([key, value]) => row[key as keyof OrderProductionCase] === value));
        if (!row || failCaseCas) return { count: 0 };
        const { version, ...updates } = data;
        Object.assign(row, updates, { version: row.version + version.increment });
        return { count: 1 };
      },
    },
    orderProductionEvent: {
      create: async ({ data }: { data: Prisma.OrderProductionEventUncheckedCreateInput }) => {
        attempts.push("audit");
        if (failAudit || draft.events.some((item) => item.caseId === data.caseId && item.version === data.version)) throw new Error("fixture audit failure");
        draft.events.push({ createdAt: new Date(), ...data });
      },
    },
    productionSupplier: { findUnique: async ({ where }: { where: { id: string } }) => draft.suppliers.find((row) => row.id === where.id) ?? null },
    orderStatusLog: { create: async ({ data }: { data: Prisma.OrderStatusLogUncheckedCreateInput }) => ({ id: draft.statusLogs.push(data) }) },
    paymentIntent: { findFirst: async () => null },
    trackingToken: { updateMany: async () => { draft.expiredTracking = true; } },
    deliveryPhoto: {
      findFirst: async () => draft.photos.includes(PhotoType.BEFORE_DELIVERY) ? { id: 1 } : null,
      findMany: async () => draft.photos.map((photoType) => ({ photoType })),
    },
  };
}

function currentCase() { return db.cases.find((row) => row.closedAt === null); }
function as(who: Actor) { mock.actor.mockResolvedValue(who); }
function legacy(toStatus: OrderStatus, version = db.order.version) {
  return transitionOrderStatusCommand({ orderId: db.order.id, version, expectedOrderStatus: db.order.orderStatus, toStatus });
}
function snapshot() {
  const row = currentCase();
  if (!row) throw new Error("fixture expected an active case");
  return { orderId: db.order.id, orderVersion: db.order.version, case: { caseId: row.id, cycle: row.cycle, caseVersion: row.version } };
}
function cutInput(): ProductionAdvanceInput {
  const current = currentCase();
  return { action: "CREATE_CUT_ORDER", orderId: db.order.id, orderVersion: db.order.version, case: current ? snapshot().case : null, cutOrderText: text, requestedSlaText };
}
function setStage(
  stage: string,
  orderStatus: OrderStatus = stage === "AWAITING_CUT_ORDER" ? OrderStatus.NO_STOCK : (stage as OrderStatus),
) {
  db.order.orderStatus = orderStatus;
  db.cases.push({ id: id(1), orderId: db.order.id, cycle: 1, stage, version: 3, cutOrderText: text, requestedSlaText, supplierId: id(50), closedAt: null, createdAt: new Date(), updatedAt: new Date() });
}
const ok = { success: true };
const denied = { success: false, error: { code: "FORBIDDEN" } };
const stale = { success: false, error: { code: "VERSION_CONFLICT" } };
const blocked = { success: false, error: { code: "INVALID_STATUS_TRANSITION" } };

beforeEach(() => {
  vi.clearAllMocks();
  db = initial();
  failAudit = failCaseCas = failOrderCas = false;
  attempts = [];
  sequence = Promise.resolve();
  mock.transaction.mockImplementation((callback: (tx: ReturnType<typeof txFor>) => Promise<unknown>) => {
    const job = sequence.then(async () => {
      const draft = structuredClone(db);
      const result = await callback(txFor(draft));
      db = draft;
      return result;
    });
    sequence = job.catch(() => undefined);
    return job;
  });
  mock.prepare.mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
  mock.createSupplier.mockImplementation(async ({ data }: { data: { name: string } }) => {
    const supplier = { id: id(51), name: data.name };
    db.suppliers.push(supplier);
    return supplier;
  });
});

describe("transactional production and legacy status", () => {
  it("runs official production statuses, notifies & broadcasts at every step, and closes case when entering PREPARING", async () => {
    const originalSla = db.order.slaDeadline;
    as(coordinator);
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(ok);
    expect(attempts).toEqual(["orderCAS", "caseCreate", "audit"]);
    as(sales);
    await expect(advanceProductionAction(cutInput())).resolves.toMatchObject({
      ...ok,
      data: { stage: "CUT_ORDER_CREATED", orderStatus: "CUT_ORDER_CREATED", caseVersion: 1 },
    });
    as(procurement);
    await expect(createProductionSupplierAction({ name: "NCC mới" })).resolves.toMatchObject({ ...ok, data: { supplierId: id(51) } });
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_SUPPLIER_ORDER", supplierId: id(51) })).resolves.toMatchObject(ok);
    await expect(advanceProductionAction({ ...snapshot(), action: "START_PULLING" })).resolves.toMatchObject(ok);
    as(warehouse);
    const ref = snapshot();
    const verify = vi.fn().mockResolvedValue(["GOODS"]);
    await expect(advanceProductionCommand({ ...ref, action: "CONFIRM_WAREHOUSE_RECEIPT" }, verify)).resolves.toMatchObject(ok);
    expect(verify).toHaveBeenCalledWith(expect.anything(), { actorId: warehouse.id, orderId: ref.orderId, orderVersion: ref.orderVersion, ...ref.case });
    as(coordinator);
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_STOCK_READY" })).resolves.toMatchObject({
      ...ok,
      data: { stage: "STOCK_READY", orderStatus: "STOCK_READY", cycle: 1, caseVersion: 5, orderVersion: 16 },
    });
    expect(currentCase()).toMatchObject({ cutOrderText: text, requestedSlaText, supplierId: id(51), stage: "STOCK_READY" });
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(ok);
    expect(currentCase()).toBeUndefined();
    expect(db.cases[0]?.closedAt).toBeInstanceOf(Date);
    expect(db.order).toMatchObject({ orderStatus: OrderStatus.PREPARING, slaDeadline: originalSla, paymentStatus: PaymentStatus.CASH });
    expect(db.events.map(({ action, fromStage, toStage, actorId, version }) => [action, fromStage, toStage, actorId, version])).toEqual([
      ["MARK_NO_STOCK", null, "AWAITING_CUT_ORDER", coordinator.id, 0],
      ["CREATE_CUT_ORDER", "AWAITING_CUT_ORDER", "CUT_ORDER_CREATED", sales.id, 1],
      ["CONFIRM_SUPPLIER_ORDER", "CUT_ORDER_CREATED", "SUPPLIER_ORDERED", procurement.id, 2],
      ["START_PULLING", "SUPPLIER_ORDERED", "PULLING", procurement.id, 3],
      ["CONFIRM_WAREHOUSE_RECEIPT", "PULLING", "WAREHOUSE_RECEIVED", warehouse.id, 4],
      ["CONFIRM_STOCK_READY", "WAREHOUSE_RECEIVED", "STOCK_READY", coordinator.id, 5],
      ["CLOSE_CASE", "STOCK_READY", null, coordinator.id, 6],
    ]);
    expect(db.events.every((item) => item.createdAt instanceof Date)).toBe(true);
    expect(db.statusLogs.map((item) => item.toStatus)).toEqual([
      "NO_STOCK",
      "CUT_ORDER_CREATED",
      "SUPPLIER_ORDERED",
      "PULLING",
      "WAREHOUSE_RECEIVED",
      "STOCK_READY",
      "PREPARING",
    ]);
    expect(mock.prepare.mock.calls.map(([, drafts]) => drafts.map(({ eventCode }: { eventCode: string }) => eventCode))).toEqual([
      [E.ORDER_STATUS_NO_STOCK],
      [E.ORDER_PRODUCTION_CUT_ORDER_CREATED],
      [E.ORDER_STATUS_SUPPLIER_ORDERED],
      [E.ORDER_STATUS_PULLING],
      [E.ORDER_STATUS_WAREHOUSE_RECEIVED],
      [E.ORDER_STATUS_STOCK_READY],
      [E.ORDER_STATUS_PREPARING],
    ]);
    expect(mock.publish).toHaveBeenCalledTimes(7);
  });

  it("denies broad legacy grants at CREATED → NO_STOCK without exact production permission", async () => {
    as({ ...coordinator, permissions: coordinator.permissions.filter((permission) => permission !== P.MARK_NO_STOCK) });
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(denied);
    expect(attempts).toEqual([]);
  });

  it("denies the broad order viewer / other Sales owner without touching either version", async () => {
    setStage("AWAITING_CUT_ORDER");
    as({ ...sales, id: 77, permissions: [...sales.permissions, O.VIEW_ENTIRE] });
    await expect(advanceProductionAction(cutInput())).resolves.toMatchObject(denied);
    expect(attempts).toEqual([]);
  });

  it("opens preexisting NO_STOCK only on explicit own CREATE_CUT_ORDER with one actual audit", async () => {
    db.order.orderStatus = OrderStatus.NO_STOCK;
    as(sales);
    await expect(advanceProductionAction(cutInput())).resolves.toMatchObject({ ...ok, data: { caseVersion: 0, cycle: 1 } });
    expect(db.events).toEqual([expect.objectContaining({ action: "CREATE_CUT_ORDER", fromStage: null, toStage: "CUT_ORDER_CREATED", version: 0 })]);
    expect(db.statusLogs).toHaveLength(1);
    expect(db.statusLogs[0]).toMatchObject({ fromStatus: "NO_STOCK", toStatus: "CUT_ORDER_CREATED" });
    expect(mock.prepare).toHaveBeenCalledExactlyOnceWith(expect.anything(), [expect.objectContaining({
      eventCode: E.ORDER_PRODUCTION_CUT_ORDER_CREATED,
      productionRecord: expect.objectContaining({
        orderStatus: "CUT_ORDER_CREATED",
        activeCase: { id: id(1), orderId: db.order.id, cycle: 1, stage: "CUT_ORDER_CREATED", closedAt: null },
      }),
    })]);
  });

  it("requires the current Order version as well as the exact active case ID, cycle and version", async () => {
    setStage("AWAITING_CUT_ORDER");
    as(sales);
    const input = cutInput();
    const ref = snapshot().case;
    for (const mismatch of [
      { orderVersion: db.order.version - 1 }, { case: { ...ref, cycle: 2 } },
      { case: { ...ref, caseVersion: 2 } }, { case: { ...ref, caseId: id(2) } }, { case: null },
    ]) await expect(advanceProductionAction({ ...input, ...mismatch })).resolves.toMatchObject(stale);
    expect(attempts).toEqual([]);
  });

  it("allows only one audit and one write for competing submissions with the same versions", async () => {
    setStage("AWAITING_CUT_ORDER");
    as(sales);
    const input = cutInput();
    const both = await Promise.all([advanceProductionAction(input), advanceProductionAction(input)]);
    expect(both).toMatchObject([ok, stale]);
    expect(db.appliedOrderCas).toBe(1);
    expect(db.events).toHaveLength(1);
    expect(currentCase()?.version).toBe(4);
    expect(mock.prepare).toHaveBeenCalledExactlyOnceWith(expect.anything(), [expect.objectContaining({ eventCode: E.ORDER_PRODUCTION_CUT_ORDER_CREATED })]);
  });

  it("allows only one active case on concurrent legacy entry", async () => {
    as(coordinator);
    const input = { orderId: db.order.id, version: db.order.version, toStatus: OrderStatus.NO_STOCK };
    const both = await Promise.all([transitionOrderStatusCommand(input), transitionOrderStatusCommand(input)]);
    expect(both).toMatchObject([ok, stale]);
    expect(db.cases).toHaveLength(1);
    expect(db.events).toHaveLength(1);
    expect(db.statusLogs).toHaveLength(1);
    expect(mock.prepare).toHaveBeenCalledExactlyOnceWith(expect.anything(), [expect.objectContaining({ eventCode: E.ORDER_STATUS_NO_STOCK })]);
  });

  it("rolls back cut order and audit if notification persistence fails, then allows one retry", async () => {
    setStage("AWAITING_CUT_ORDER");
    as(sales);
    const input = cutInput();
    const before = structuredClone(db);
    mock.prepare.mockRejectedValueOnce(new Error("fixture outbox failure"));
    await expect(advanceProductionAction(input)).resolves.toMatchObject({ success: false, error: { code: "ORDER_OPERATION_FAILED" } });
    expect(db).toEqual(before);
    expect(mock.publish).not.toHaveBeenCalled();
    expect(mock.revalidate).not.toHaveBeenCalled();
    await expect(advanceProductionAction(input)).resolves.toMatchObject(ok);
    await expect(advanceProductionAction(input)).resolves.toMatchObject(stale);
    expect(db.events).toHaveLength(1);
    expect(mock.prepare).toHaveBeenCalledTimes(2); // one rolled back, one committed; stale replay never reaches it.
  });

  it("does not apply a case or event before the Order CAS; case CAS failure rolls Order back", async () => {
    setStage("AWAITING_CUT_ORDER");
    as(sales);
    failOrderCas = true;
    await expect(advanceProductionAction(cutInput())).resolves.toMatchObject(stale);
    expect(attempts).toEqual(["orderCAS"]);
    failOrderCas = false;
    failCaseCas = true;
    await expect(advanceProductionAction(cutInput())).resolves.toMatchObject(stale);
    expect(attempts).toEqual(["orderCAS", "orderCAS", "caseCAS"]);
    expect(db.order.version).toBe(10);
    expect(db.events).toHaveLength(0);
  });

  it("rolls back entry with its case when audit fails; publishes nothing", async () => {
    failAudit = true;
    as(coordinator);
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject({ success: false, error: { code: "ORDER_OPERATION_FAILED" } });
    expect(db.order.orderStatus).toBe(OrderStatus.CREATED);
    expect(db.order.version).toBe(10);
    expect(db.cases).toHaveLength(0);
    expect(db.statusLogs).toHaveLength(0);
    expect(mock.publish).not.toHaveBeenCalled();
  });

  it("blocks legacy preparing even when no case exists; stale entry does not rebase", async () => {
    as(coordinator);
    await expect(legacy(OrderStatus.NO_STOCK, db.order.version - 1)).resolves.toMatchObject(stale);
    db.order.orderStatus = OrderStatus.NO_STOCK;
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(blocked);
    expect(attempts).toEqual([]);
  });

  it("blocks direct stock-ready before receipt and blocks preparing while in WAREHOUSE_RECEIVED", async () => {
    as(coordinator);
    setStage("PULLING");
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_STOCK_READY" })).resolves.toMatchObject(denied);
    currentCase()!.stage = "WAREHOUSE_RECEIVED";
    db.order.orderStatus = OrderStatus.WAREHOUSE_RECEIVED;
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(blocked);
    expect(attempts).toEqual([]);
  });

  it("fails receipt closed at the actual Server Action; verifier with zero kinds rolls back while 1 kind advances", async () => {
    setStage("PULLING");
    as(warehouse);
    const input = { ...snapshot(), action: "CONFIRM_WAREHOUSE_RECEIPT" } as const;
    const noEvidence = { success: false, error: { code: "RECEIPT_EVIDENCE_REQUIRED" } };
    await expect(advanceProductionAction(input)).resolves.toMatchObject(noEvidence);
    expect(attempts).toEqual([]);
    await expect(advanceProductionCommand(input, async () => [])).resolves.toMatchObject(noEvidence);
    expect(db.order.version).toBe(10);
    expect(currentCase()?.stage).toBe("PULLING");
    expect(db.events).toHaveLength(0);
    await expect(advanceProductionCommand(input, async () => ["GOODS"])).resolves.toMatchObject(ok);
    expect(db.order.orderStatus).toBe(OrderStatus.WAREHOUSE_RECEIVED);
    expect(currentCase()?.stage).toBe("WAREHOUSE_RECEIVED");
  });

  it("rejects missing supplier or missing catalog permission; can select a persisted one", async () => {
    setStage("CUT_ORDER_CREATED");
    as(sales);
    await expect(createProductionSupplierAction({ name: "NCC fixture" })).resolves.toMatchObject(denied);
    expect(mock.createSupplier).not.toHaveBeenCalled();
    as(procurement);
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_SUPPLIER_ORDER", supplierId: id(99) })).resolves.toMatchObject({ success: false, error: { code: "INVALID_INPUT" } });
    expect(attempts).toEqual([]);
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_SUPPLIER_ORDER", supplierId: id(50) })).resolves.toMatchObject(ok);
    expect(currentCase()?.supplierId).toBe(id(50));
  });

  it("closes on cancel, then opens a new cycle after reopen; refuses the old case", async () => {
    setStage("AWAITING_CUT_ORDER");
    const first = snapshot().case;
    as(coordinator);
    await expect(legacy(OrderStatus.CANCELLED)).resolves.toMatchObject(ok);
    expect(db.cases[0].closedAt).toBeInstanceOf(Date);
    expect(db.events[0]).toMatchObject({ action: "CLOSE_CASE", fromStage: "AWAITING_CUT_ORDER", toStage: null, version: 4 });
    await expect(legacy(OrderStatus.CREATED)).resolves.toMatchObject(ok);
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(ok);
    expect(currentCase()).toMatchObject({ id: id(2), cycle: 2, stage: "AWAITING_CUT_ORDER", version: 0 });
    as(sales);
    await expect(advanceProductionAction({ ...cutInput(), case: first })).resolves.toMatchObject(stale);
    expect(db.events).toHaveLength(2);
  });

  it("closes on legacy reset to NO_STOCK, and explicit Sales CREATE_CUT_ORDER opens cycle 2", async () => {
    setStage("STOCK_READY", OrderStatus.STOCK_READY);
    as(coordinator);
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(ok);
    expect(currentCase()).toBeUndefined();
    await expect(legacy(OrderStatus.PREPARED)).resolves.toMatchObject(ok);
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(ok);
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(blocked);
    as(sales);
    await expect(advanceProductionAction(cutInput())).resolves.toMatchObject({ ...ok, data: { cycle: 2, orderStatus: "CUT_ORDER_CREATED" } });
    expect(db.events.map(({ action }) => action)).toEqual(["CLOSE_CASE", "CREATE_CUT_ORDER"]);
  });

  it("leaves ordinary in-stock progression intact, including semantic rebase and legacy notifications", async () => {
    as(coordinator);
    await expect(legacy(OrderStatus.PREPARING, db.order.version - 1)).resolves.toMatchObject(ok);
    await expect(legacy(OrderStatus.PREPARED)).resolves.toMatchObject(ok);
    expect(db.events).toEqual([]);
    expect(db.statusLogs.map((item) => item.toStatus)).toEqual(["PREPARING", "PREPARED"]);
    expect(mock.prepare).toHaveBeenCalledTimes(2);
  });

  it("does not commit a status change or publish if its production audit fails", async () => {
    setStage("WAREHOUSE_RECEIVED");
    failAudit = true;
    as(coordinator);
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_STOCK_READY" })).resolves.toMatchObject({ success: false, error: { code: "ORDER_OPERATION_FAILED" } });
    expect(db.order).toMatchObject({ version: 10, orderStatus: OrderStatus.WAREHOUSE_RECEIVED });
    expect(currentCase()).toMatchObject({ stage: "WAREHOUSE_RECEIVED", version: 3 });
    expect(db.statusLogs).toEqual([]);
    expect(mock.publish).not.toHaveBeenCalled();
  });

  it("blocks the delivery path while any active production case remains open", async () => {
    setStage("STOCK_READY", OrderStatus.PREPARED);
    db.photos = [PhotoType.BEFORE_DELIVERY];
    as(driver);
    await expect(legacy(OrderStatus.DELIVERING)).resolves.toMatchObject(blocked);
    expect(attempts).toEqual([]);
  });

  it("never commits a stale cancel and cut-order creation from the same Order snapshot", async () => {
    setStage("AWAITING_CUT_ORDER");
    as(actor(sales.id, "admin", [...sales.permissions, ...coordinator.permissions]));
    const both = await Promise.all([advanceProductionAction(cutInput()), legacy(OrderStatus.CANCELLED)]);
    expect(both).toMatchObject([ok, stale]);
    expect(db.order.orderStatus).toBe(OrderStatus.CUT_ORDER_CREATED);
    expect(currentCase()?.stage).toBe("CUT_ORDER_CREATED");
    expect(db.events).toHaveLength(1);
  });

  it("rejects stale dashboard handover snapshots after closing production case into main flow", async () => {
    db.order.orderStatus = OrderStatus.PREPARED;
    db.order.orderDelivery = OrderDelivery.SELF_PICKUP;
    db.order.deliveryAddress = "";
    db.order.vehicleInfo = "";
    db.photos = [PhotoType.AFTER_DELIVERY];
    as(driver);
    const pickup = { orderId: db.order.id, toStatus: OrderStatus.DELIVERED };
    await expect(transitionOrderStatusCommand({ ...pickup, version: db.order.version - 1 })).resolves.toMatchObject(stale);
    expect(db.order.orderStatus).toBe(OrderStatus.PREPARED);
    await expect(transitionOrderStatusCommand({ ...pickup, version: db.order.version })).resolves.toMatchObject(ok);
    expect(db.order.orderStatus).toBe(OrderStatus.DELIVERED);
    expect(db.statusLogs.at(-1)).toMatchObject({ changedById: driver.id, fromStatus: OrderStatus.PREPARED, toStatus: OrderStatus.DELIVERED });
  });

  it.each([
    ["deliveryAddress", "Thiếu địa chỉ giao hàng"],
    ["vehicleInfo", "Thiếu thông tin xe giao"],
  ] as const)("does not start DELIVERY if %s is missing, even with saved before evidence", async (field, reason) => {
    db.order.orderStatus = OrderStatus.PREPARED;
    db.order[field] = "";
    db.photos = [PhotoType.BEFORE_DELIVERY];
    as(driver);
    await expect(legacy(OrderStatus.DELIVERING)).resolves.toMatchObject({ success: false,
      error: { code: "INVALID_STATUS_TRANSITION", message: `${reason}.` } });
    expect(db.order.orderStatus).toBe(OrderStatus.PREPARED);
    expect(db.statusLogs).toEqual([]);
  });

  it.each([OrderDelivery.DELIVERY, OrderDelivery.SELF_PICKUP])("after STOCK_READY -> PREPARING -> PREPARED preserves %s assignee/photos and tracking expiry", async (method) => {
    setStage("STOCK_READY", OrderStatus.STOCK_READY);
    db.order.orderDelivery = method;
    as(coordinator);
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(ok);
    await expect(legacy(OrderStatus.PREPARED)).resolves.toMatchObject(ok);
    expect(currentCase()).toBeUndefined();
    const next = method === OrderDelivery.DELIVERY ? OrderStatus.DELIVERING : OrderStatus.DELIVERED;
    await expect(legacy(next)).resolves.toMatchObject(denied);
    as(driver);
    await expect(legacy(next)).resolves.toMatchObject(blocked);
    if (method === OrderDelivery.DELIVERY) {
      db.photos = [PhotoType.BEFORE_DELIVERY];
      await expect(legacy(next)).resolves.toMatchObject(ok);
      db.photos.push(PhotoType.AFTER_DELIVERY);
      await expect(legacy(OrderStatus.DELIVERED)).resolves.toMatchObject(blocked);
      db.photos.push(PhotoType.RECEIPT);
    } else db.photos = [PhotoType.AFTER_DELIVERY];
    await expect(legacy(OrderStatus.DELIVERED)).resolves.toMatchObject(ok);
    expect(db.order.deliveredAt).toBeInstanceOf(Date);
    expect(db.expiredTracking).toBe(true);
    expect(db.events).toHaveLength(1);
    expect(db.events[0]).toMatchObject({ action: "CLOSE_CASE", fromStage: "STOCK_READY", toStage: null });
  });
});
