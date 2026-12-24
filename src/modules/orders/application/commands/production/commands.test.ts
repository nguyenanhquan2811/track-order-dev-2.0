import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType, type OrderProductionCase, type Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import type { Actor } from "@/modules/authz/domain/actor";
import { NOTIFICATION_EVENT_CODES as E } from "@/modules/notifications/catalog";
import { advanceProductionAction, createProductionSupplierAction } from "../../../productionActions";
import { transitionOrderStatusCommand } from "../transitionOrderStatus";
import type { ProductionAdvanceInput } from "./input";

const mock = vi.hoisted(() => ({
  transaction: vi.fn(), actor: vi.fn(), publish: vi.fn(), prepare: vi.fn(),
  createSupplier: vi.fn(), logError: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("@/infrastructure/db", () => ({
  prisma: { $transaction: mock.transaction, productionSupplier: { create: mock.createSupplier } },
}));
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
const coordinator = actor(1, "coordinator", [P.VIEW, P.MARK_NO_STOCK, P.START_CUTTING, P.FINISH_CUTTING, O.VIEW_DETAIL, O.VIEW_ENTIRE, O.UPDATE_STATUS, O.UPDATE_INFOR, O.UPDATE_DELIVERY, O.CANCEL, O.REOPEN]);
const sales = actor(2, "sales", [P.VIEW, P.CREATE_CUT_ORDER]);
const procurement = actor(3, "procurement", [P.VIEW, P.VIEW_SUPPLIERS, P.CREATE_SUPPLIER, P.START_PULLING, O.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
const warehouse = actor(4, "warehouse", [P.VIEW, P.UPLOAD_RECEIPT, P.CONFIRM_WAREHOUSE_RECEIPT, O.VIEW, O.VIEW_DETAIL, O.VIEW_ENTIRE]);
const driver = actor(5, "shipper", [O.UPDATE_STATUS, O.UPDATE_DELIVERY]);
const id = (index: number) => `c${String(index).padStart(24, "0")}`;
const text = "  C150-65x86(HN)(BB) - 2R\nF kem 100-65x86-3.2 RAM\n";
const requestedSlaText = "  trước 8h sáng mai \n";
const startOrder = () => ({
  id: 41, orderCode: "BH12345", version: 10, createdById: sales.id, deliveryPersonId: driver.id,
  orderStatus: OrderStatus.CREATED as OrderStatus, orderDelivery: OrderDelivery.DELIVERY as OrderDelivery,
  paymentStatus: PaymentStatus.CASH, totalAmount: null, deliveredAt: null as Date | null,
  slaDeadline: new Date("2026-12-12T08:00:00+07:00"), deliveryAddress: "Địa chỉ fixture", vehicleInfo: "Xe fixture",
  procurementNote: null as string | null,
});
const initial = () => ({
  order: startOrder(), cases: [] as OrderProductionCase[],
  suppliers: [{ id: id(50), name: "NCC có sẵn" }],
  statusLogs: [] as Prisma.OrderStatusLogUncheckedCreateInput[],
  photos: [] as PhotoType[], expiredTracking: false, appliedOrderCas: 0,
});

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
          nextTrack: data.nextTrack ?? null,
          closedAt: data.closedAt ? new Date(data.closedAt) : null,
          cutOrderText: data.cutOrderText ?? null, requestedSlaText: data.requestedSlaText ?? null,
          supplierId: data.supplierId ?? null,
          version: data.version ?? 0, createdAt: data.createdAt ? new Date(data.createdAt) : new Date(), updatedAt: new Date(),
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
    productionSupplier: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        draft.suppliers.find((row) => row.id === where.id) ?? null,
    },
    orderStatusLog: {
      create: async ({ data }: { data: Prisma.OrderStatusLogUncheckedCreateInput }) => {
        attempts.push("audit");
        if (failAudit) throw new Error("fixture audit failure");
        return { id: draft.statusLogs.push(data) };
      },
    },
    paymentIntent: { findFirst: async () => null },
    trackingToken: { updateMany: async () => { draft.expiredTracking = true; } },
    deliveryPhoto: {
      findFirst: async ({ where }: { where: { photoType?: PhotoType } }) =>
        where.photoType && draft.photos.includes(where.photoType) ? { id: 1 } : null,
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
function cutInput(nextTrack: "CUTTING" | "PULLING" = "PULLING"): ProductionAdvanceInput {
  const current = currentCase();
  return { action: "CREATE_CUT_ORDER", orderId: db.order.id, orderVersion: db.order.version, case: current ? snapshot().case : null, cutOrderText: text, requestedSlaText, nextTrack };
}
function setStage(
  stage: string,
  options: { orderStatus?: OrderStatus; nextTrack?: "CUTTING" | "PULLING" | null } = {},
) {
  const orderStatus = options.orderStatus ?? (stage === "AWAITING_CUT_ORDER" ? OrderStatus.NO_STOCK : (stage as OrderStatus));
  db.order.orderStatus = orderStatus;
  db.cases.push({
    id: id(1), orderId: db.order.id, cycle: 1, stage,
    nextTrack: options.nextTrack === undefined ? (stage === "CUTTING" ? "CUTTING" : stage === "PULLING" ? "PULLING" : null) : options.nextTrack,
    version: 3, cutOrderText: text, requestedSlaText, supplierId: null, closedAt: null, createdAt: new Date(), updatedAt: new Date(),
  });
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

describe("transactional production V2 and legacy status", () => {
  it("runs the pulling branch (CUT_ORDER_CREATED -> PULLING -> STOCK_READY -> PREPARING) with WAREHOUSE_RECEIPT photo", async () => {
    const originalSla = db.order.slaDeadline;
    as(coordinator);
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(ok);
    as(sales);
    await expect(advanceProductionAction(cutInput("PULLING"))).resolves.toMatchObject({
      ...ok,
      data: { stage: "CUT_ORDER_CREATED", nextTrack: "PULLING", orderStatus: "CUT_ORDER_CREATED", caseVersion: 1 },
    });
    as(procurement);
    await expect(createProductionSupplierAction({ name: "NCC mới" })).resolves.toMatchObject({
      ...ok,
      data: { supplierId: id(51) },
    });
    await expect(advanceProductionAction({
      ...snapshot(),
      action: "START_PULLING",
      supplierId: id(51),
      procurementNote: "  NCC giao 15h chiều  ",
    })).resolves.toMatchObject({
      ...ok,
      data: { stage: "PULLING", nextTrack: "PULLING", orderStatus: "PULLING", caseVersion: 2 },
    });
    expect(currentCase()?.supplierId).toBe(id(51));
    expect(db.order.procurementNote).toBe("NCC giao 15h chiều");
    expect(db.statusLogs[2]?.note).toBe("Nhà cung cấp: NCC mới");
    as(warehouse);
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_WAREHOUSE_RECEIPT" })).resolves.toMatchObject({
      success: false,
      error: { code: "RECEIPT_EVIDENCE_REQUIRED" },
    });
    db.photos = [PhotoType.WAREHOUSE_RECEIPT];
    await expect(advanceProductionAction({ ...snapshot(), action: "CONFIRM_WAREHOUSE_RECEIPT" })).resolves.toMatchObject({
      ...ok,
      data: { stage: "STOCK_READY", nextTrack: "PULLING", orderStatus: "STOCK_READY", caseVersion: 3 },
    });
    as(coordinator);
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(ok);
    expect(currentCase()).toBeUndefined();
    expect(db.order).toMatchObject({ orderStatus: OrderStatus.PREPARING, slaDeadline: originalSla });
    expect(db.statusLogs.map(({ fromStatus, toStatus, changedById }) => [fromStatus, toStatus, changedById])).toEqual([
      [OrderStatus.CREATED, OrderStatus.NO_STOCK, coordinator.id],
      [OrderStatus.NO_STOCK, OrderStatus.CUT_ORDER_CREATED, sales.id],
      [OrderStatus.CUT_ORDER_CREATED, OrderStatus.PULLING, procurement.id],
      [OrderStatus.PULLING, OrderStatus.STOCK_READY, warehouse.id],
      [OrderStatus.STOCK_READY, OrderStatus.PREPARING, coordinator.id],
    ]);
    expect(db.cases[0]?.createdAt).toEqual(db.statusLogs[0]?.createdAt);
    expect(db.cases[0]?.closedAt).toEqual(db.statusLogs[4]?.createdAt);
    expect(mock.prepare.mock.calls.map(([, drafts]) => drafts.map(({ eventCode }: { eventCode: string }) => eventCode))).toEqual([
      [E.ORDER_STATUS_NO_STOCK],
      [E.ORDER_PRODUCTION_CUT_ORDER_CREATED],
      [E.ORDER_STATUS_PULLING],
      [E.ORDER_STATUS_STOCK_READY],
      [E.ORDER_STATUS_PREPARING],
    ]);
  });

  it("runs the cutting branch (CUT_ORDER_CREATED(CUTTING) -> CUTTING -> STOCK_READY -> PREPARING)", async () => {
    as(coordinator);
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(ok);
    as(sales);
    await expect(advanceProductionAction(cutInput("CUTTING"))).resolves.toMatchObject({
      ...ok,
      data: { stage: "CUT_ORDER_CREATED", nextTrack: "CUTTING", orderStatus: "CUT_ORDER_CREATED" },
    });
    as(procurement);
    await expect(advanceProductionAction({ ...snapshot(), action: "START_PULLING", supplierId: id(50) })).resolves.toMatchObject(denied);
    as(coordinator);
    await expect(advanceProductionAction({ ...snapshot(), action: "START_CUTTING" })).resolves.toMatchObject({
      ...ok,
      data: { stage: "CUTTING", nextTrack: "CUTTING", orderStatus: "CUTTING" },
    });
    await expect(advanceProductionAction({ ...snapshot(), action: "FINISH_CUTTING" })).resolves.toMatchObject({
      ...ok,
      data: { stage: "STOCK_READY", nextTrack: "CUTTING", orderStatus: "STOCK_READY" },
    });
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(ok);
    expect(currentCase()).toBeUndefined();
    expect(mock.prepare.mock.calls.map(([, drafts]) => drafts.map(({ eventCode }: { eventCode: string }) => eventCode))).toEqual([
      [E.ORDER_STATUS_NO_STOCK],
      [E.ORDER_PRODUCTION_CUT_ORDER_CUTTING],
      [E.ORDER_STATUS_CUTTING],
      [E.ORDER_STATUS_STOCK_READY],
      [E.ORDER_STATUS_PREPARING],
    ]);
  });

  it("allows Sales to switch track at CUT_ORDER_CREATED (keeping status) and between CUTTING <-> PULLING", async () => {
    setStage("CUT_ORDER_CREATED", { nextTrack: "CUTTING" });
    as(sales);
    await expect(advanceProductionAction({ ...snapshot(), action: "SWITCH_TRACK", targetTrack: "PULLING" })).resolves.toMatchObject({
      ...ok,
      data: { stage: "CUT_ORDER_CREATED", nextTrack: "PULLING", orderStatus: "CUT_ORDER_CREATED", orderVersion: 11, caseVersion: 4 },
    });
    expect(db.statusLogs.at(-1)?.note).toContain("Đổi hướng lệnh cắt sang Đang kéo");
    expect(mock.prepare.mock.calls.at(-1)?.[1][0].eventCode).toBe(E.ORDER_PRODUCTION_CUT_ORDER_CREATED);

    as(procurement);
    await expect(advanceProductionAction({ ...snapshot(), action: "START_PULLING", supplierId: id(99) })).resolves.toMatchObject({
      success: false,
      error: { code: "INVALID_INPUT" },
    });
    await expect(advanceProductionAction({ ...snapshot(), action: "START_PULLING", supplierId: id(50) })).resolves.toMatchObject(ok);
    expect(currentCase()?.supplierId).toBe(id(50));
    as(sales);
    await expect(advanceProductionAction({ ...snapshot(), action: "SWITCH_TRACK", targetTrack: "CUTTING" })).resolves.toMatchObject({
      ...ok,
      data: { stage: "CUTTING", nextTrack: "CUTTING", orderStatus: "CUTTING" },
    });
    expect(db.statusLogs.at(-1)?.note).toContain("Chuyển hướng từ Đang kéo sang Đang cắt");
    expect(mock.prepare.mock.calls.at(-1)?.[1][0].eventCode).toBe(E.ORDER_STATUS_CUTTING);

    await expect(advanceProductionAction({ ...snapshot(), action: "SWITCH_TRACK", targetTrack: "PULLING" })).resolves.toMatchObject({
      ...ok,
      data: { stage: "PULLING", nextTrack: "PULLING", orderStatus: "PULLING" },
    });
    expect(mock.prepare.mock.calls.at(-1)?.[1][0].eventCode).toBe(E.ORDER_STATUS_PULLING);
  });

  it("opens preexisting NO_STOCK only on explicit own CREATE_CUT_ORDER with nextTrack", async () => {
    db.order.orderStatus = OrderStatus.NO_STOCK;
    as(sales);
    await expect(advanceProductionAction(cutInput("CUTTING"))).resolves.toMatchObject({ ...ok, data: { caseVersion: 0, cycle: 1, nextTrack: "CUTTING" } });
    expect(db.statusLogs).toHaveLength(1);
    expect(db.statusLogs[0]).toMatchObject({ fromStatus: "NO_STOCK", toStatus: "CUT_ORDER_CREATED", note: "Hướng tiếp theo: Đang cắt" });
    expect(db.cases[0]?.createdAt).toEqual(db.statusLogs[0]?.createdAt);
    expect(mock.prepare).toHaveBeenCalledExactlyOnceWith(expect.anything(), [expect.objectContaining({
      eventCode: E.ORDER_PRODUCTION_CUT_ORDER_CUTTING,
      productionRecord: expect.objectContaining({
        orderStatus: "CUT_ORDER_CREATED",
        activeCase: { id: id(1), orderId: db.order.id, cycle: 1, stage: "CUT_ORDER_CREATED", nextTrack: "CUTTING", closedAt: null },
      }),
    })]);
  });

  it("denies broad legacy grants at CREATED -> NO_STOCK and non-owner cut order creation", async () => {
    as({ ...coordinator, permissions: coordinator.permissions.filter((permission) => permission !== P.MARK_NO_STOCK) });
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(denied);
    expect(attempts).toEqual([]);

    setStage("AWAITING_CUT_ORDER");
    as({ ...sales, id: 77, permissions: [...sales.permissions, O.VIEW_ENTIRE] });
    await expect(advanceProductionAction(cutInput())).resolves.toMatchObject(denied);
    expect(attempts).toEqual([]);
  });

  it("requires exact active case ID, cycle, orderVersion and caseVersion", async () => {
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

  it("allows only one write for competing submissions and rolls back on audit/notification failure", async () => {
    setStage("AWAITING_CUT_ORDER");
    as(sales);
    const input = cutInput();
    const both = await Promise.all([advanceProductionAction(input), advanceProductionAction(input)]);
    expect(both).toMatchObject([ok, stale]);
    expect(db.appliedOrderCas).toBe(1);
    expect(db.statusLogs).toHaveLength(1);

    db = initial();
    setStage("CUTTING");
    const before = structuredClone(db);
    failAudit = true;
    mock.publish.mockClear();
    as(coordinator);
    await expect(advanceProductionAction({ ...snapshot(), action: "FINISH_CUTTING" })).resolves.toMatchObject({ success: false, error: { code: "ORDER_OPERATION_FAILED" } });
    expect(db).toEqual(before);
    expect(mock.publish).not.toHaveBeenCalled();

    failAudit = false;
    mock.prepare.mockRejectedValueOnce(new Error("outbox failure"));
    await expect(advanceProductionAction({ ...snapshot(), action: "FINISH_CUTTING" })).resolves.toMatchObject({ success: false, error: { code: "ORDER_OPERATION_FAILED" } });
    expect(db).toEqual(before);
    expect(mock.publish).not.toHaveBeenCalled();
  });

  it("closes on cancel, opens cycle 2 on reopen, and refuses preparing while case is active", async () => {
    setStage("CUTTING");
    const first = snapshot().case;
    as(coordinator);
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(blocked);
    await expect(legacy(OrderStatus.CANCELLED)).resolves.toMatchObject(ok);
    expect(db.cases[0].closedAt).toBeInstanceOf(Date);
    await expect(legacy(OrderStatus.CREATED)).resolves.toMatchObject(ok);
    await expect(legacy(OrderStatus.NO_STOCK)).resolves.toMatchObject(ok);
    expect(currentCase()).toMatchObject({ id: id(2), cycle: 2, stage: "AWAITING_CUT_ORDER", version: 0 });
    as(sales);
    await expect(advanceProductionAction({ ...cutInput(), case: first })).resolves.toMatchObject(stale);
    await expect(advanceProductionAction(cutInput("CUTTING"))).resolves.toMatchObject({ ...ok, data: { cycle: 2, nextTrack: "CUTTING" } });
  });

  it("blocks delivery path while active production case remains open and completes DELIVERY/SELF_PICKUP after STOCK_READY", async () => {
    setStage("STOCK_READY", { orderStatus: OrderStatus.PREPARED });
    db.photos = [PhotoType.BEFORE_DELIVERY];
    as(driver);
    await expect(legacy(OrderStatus.DELIVERING)).resolves.toMatchObject(blocked);

    db = initial();
    setStage("STOCK_READY", { orderStatus: OrderStatus.STOCK_READY });
    db.order.orderDelivery = OrderDelivery.SELF_PICKUP;
    as(coordinator);
    await expect(legacy(OrderStatus.PREPARING)).resolves.toMatchObject(ok);
    await expect(legacy(OrderStatus.PREPARED)).resolves.toMatchObject(ok);
    expect(currentCase()).toBeUndefined();
    as(driver);
    db.photos = [PhotoType.AFTER_DELIVERY];
    await expect(legacy(OrderStatus.DELIVERED)).resolves.toMatchObject(ok);
    expect(db.expiredTracking).toBe(true);
  });

  it("rejects supplier creation without production:create_supplier", async () => {
    as(sales);
    await expect(createProductionSupplierAction({ name: "NCC trái phép" })).resolves.toMatchObject(denied);
    expect(mock.createSupplier).not.toHaveBeenCalled();
  });
});
