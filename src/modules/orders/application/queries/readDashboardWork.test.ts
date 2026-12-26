import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import { getDashboardWork, getMyWork } from "../../queries";
import { dashboardSlaGroup } from "./readDashboardWork";

const m = vi.hoisted(() => ({
  actor: vi.fn(),
  count: vi.fn(),
  find: vi.fn(),
  cursor: vi.fn(),
  logs: vi.fn(),
  complaintCount: vi.fn(),
  complaintFind: vi.fn(),
  complaintFirst: vi.fn(),
  complaintLogs: vi.fn(),
  enableComplaintDb: false,
}));
vi.mock("@/infrastructure/db", () => {
  const baseDb = {
    order: { count: m.count, findMany: m.find, findFirst: m.cursor },
    orderStatusLog: { findMany: m.logs, fields: { newDeliveryPersonId: { $field: "newDeliveryPersonId" } } },
  };
  return {
    prisma: {
      $transaction: (run: (tx: unknown) => unknown) =>
        run(
          m.enableComplaintDb
            ? {
                ...baseDb,
                orderComplaint: {
                  count: m.complaintCount,
                  findMany: m.complaintFind,
                  findFirst: m.complaintFirst,
                },
                orderComplaintLog: {
                  findMany: m.complaintLogs,
                },
              }
            : baseDb,
        ),
    },
  };
});
vi.mock("@/modules/authz", () => ({
  requireActor: m.actor,
  AuthorizationError: class extends Error { constructor(message: string, readonly code: string) { super(message); } },
}));

const P = PERMISSIONS.PRODUCTION;
const O = PERMISSIONS.ORDER;
const baseOrder = [O.VIEW, O.VIEW_DETAIL];
const actor = (id: number, roleSlug: string, permissions: string[]) => ({ id, roleSlug, isActive: true, permissions });
const salesA = actor(3, "sales", [...baseOrder, O.CREATE, P.VIEW, P.CREATE_CUT_ORDER]);
const salesB = { ...salesA, id: 4 };
const coordinator = actor(7, "coordinator", [...baseOrder, O.UPDATE_INFOR, O.UPDATE_DELIVERY, O.UPDATE_STATUS, P.VIEW, P.MARK_NO_STOCK, P.START_CUTTING, P.FINISH_CUTTING]);
const procurement = actor(8, "procurement", [P.VIEW, P.DASHBOARD_VIEW, P.START_PULLING]);
const warehouse = actor(9, "warehouse", [P.VIEW, P.DASHBOARD_VIEW, P.CONFIRM_WAREHOUSE_RECEIPT]);
const driver = actor(21, "delivery", [...baseOrder, O.UPDATE_DELIVERY, O.UPDATE_STATUS]);
const NOW = new Date("2026-12-31T18:00:00.000Z");
const byTime = (value: string) => new Date(`2026-12-31T${value}Z`);
const caseId = (orderId: number, cycle: number) => `c${`${orderId}${cycle}`.padStart(24, "0")}`;
const pc = (orderId: number, stage: string, cycle = 1, closedAt: Date | null = null, nextTrack: string | null = null) => ({
  id: caseId(orderId, cycle), orderId, stage, nextTrack: nextTrack ?? (stage === "CUTTING" ? "CUTTING" : stage === "PULLING" || stage === "CUT_ORDER_CREATED" ? "PULLING" : null), cycle, createdAt: byTime("16:00:00"), closedAt,
});
type Data = Record<string, unknown>;
function row(id: number, fields: Data = {}) {
  const activeStage = Array.isArray(fields.productionCases)
    ? (fields.productionCases as Data[]).find((entry) => entry.closedAt === null)?.stage
    : undefined;
  const defaultStatus = typeof activeStage === "string" && activeStage !== "AWAITING_CUT_ORDER"
    ? activeStage
    : "NO_STOCK";
  return {
    id, orderCode: `BH-${id}`, orderStatus: defaultStatus, orderDelivery: "DELIVERY", createdById: 3,
    deliveryPersonId: null, deliveryAddress: null, vehicleInfo: null, slaDeadline: NOW, createdAt: new Date("2026-10-05T03:00:00Z"),
    productionCases: [], statusLogs: [], customerName: "fixture PII", totalAmount: 50000, ...fields,
  };
}

// Fixture implements only the operators this query sends to Prisma. This checks
// that policy selection happens before count/take; real SQL remains an E2E gate.
function matches(record: Data, where: Data = {}): boolean {
  return Object.entries(where).every(([key, predicate]) => {
    if (key === "AND" || key === "OR" || key === "NOT") {
      const clauses = Array.isArray(predicate) ? predicate : [predicate as Data];
      const decisions = clauses.map((part) => matches(record, part));
      return key === "OR" ? decisions.some(Boolean) : key === "AND" ? decisions.every(Boolean) : !decisions.some(Boolean);
    }
    const value = record[key];
    if (predicate === null || typeof predicate !== "object") return predicate === value;
    if (predicate instanceof Date) return comparable(predicate) === comparable(value);
    const filter = predicate as Data;
    if ("some" in filter || "none" in filter) {
      const found = (value as Data[]).some((obj) => matches(obj, (filter.some ?? filter.none) as Data));
      return "some" in filter ? found : !found;
    }
    if ("is" in filter) return value != null && matches(value as Data, filter.is as Data);
    if ("contains" in filter) {
      return String(value).toLowerCase().includes(String(filter.contains).replace(/\\([\\%_])/g, "$1").toLowerCase());
    }
    if ("in" in filter) return (filter.in as unknown[]).includes(value);
    if ("notIn" in filter) return !(filter.notIn as unknown[]).includes(value);
    if ("not" in filter) return filter.not !== value;
    if ("equals" in filter) {
      const right = record[(filter.equals as { $field: string }).$field];
      return value === right;
    }
    if (filter.gt !== undefined || filter.gte !== undefined || filter.lt !== undefined || filter.lte !== undefined) {
      const x = comparable(value);
      return (filter.gt === undefined || x > comparable(filter.gt)) && (filter.gte === undefined || x >= comparable(filter.gte)) &&
        (filter.lt === undefined || x < comparable(filter.lt)) && (filter.lte === undefined || x <= comparable(filter.lte));
    }
    return value != null && matches(value as Data, filter);
  });
}
const comparable = (value: unknown) => value instanceof Date ? value.getTime() : Number(value);
function fixture(orders: Data[], logs: Data[] = []) {
  m.count.mockImplementation(({ where }: { where: Data }) => orders.filter((order) => matches(order, where)).length);
  m.find.mockImplementation(({ where, take }: { where: Data; take: number }) => orders.filter((order) => matches(order, where))
    .sort((a, b) => comparable(a.slaDeadline) - comparable(b.slaDeadline) || comparable(a.id) - comparable(b.id))
    .slice(0, take).map((order) => ({ ...order, productionCases: (order.productionCases as Data[]).filter((entry) => entry.closedAt === null) })));
  m.cursor.mockImplementation(({ where }: { where: Data }) => orders.find((order) => matches(order, where)) ?? null);
  m.logs.mockImplementation(({ where }: { where: Data }) => logs.filter((log) => matches(log, where)).map((log) => {
    const order = log.order as Data;
    return { ...log, order: { ...order, productionCases: [...order.productionCases as Data[]]
      .sort((a, b) => comparable(b.cycle) - comparable(a.cycle)).slice(0, 1) } };
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  m.enableComplaintDb = false;
  vi.useFakeTimers(); vi.setSystemTime(NOW);
  fixture([]);
});
afterEach(() => vi.useRealTimers());

describe("personal work adapter", () => {
  it("keeps the latest ordinary preparation per order and skips cutting status logs", async () => {
    m.actor.mockResolvedValue(coordinator);
    const order = row(1, { orderStatus: "PREPARED" });
    const cut = row(2, { orderStatus: "PREPARED", productionCases: [pc(2, "CUT")] });
    const log = { typeNotification: "UPDATE_ORDER_STATUS", order, changedById: coordinator.id, createdAt: byTime("17:20:00") };
    fixture([order, cut], [
      { ...log, id: 1, fromStatus: "CREATED", toStatus: "PREPARING", createdAt: byTime("17:10:00") },
      { ...log, id: 2, fromStatus: "PREPARING", toStatus: "PREPARED" },
      { ...log, id: 3, order: cut, fromStatus: "PREPARING", toStatus: "PREPARED" },
    ]);
    expect((await getMyWork({ group: "done" })).items).toMatchObject([
      { orderId: 1, effect: "PREPARED" },
    ]);
    expect((await getMyWork()).counts.done).toBe(1);
  });

  it("paginates unique orders and keeps the card count independent of search", async () => {
    m.actor.mockResolvedValue(driver);
    const orders = Array.from({ length: 31 }, (_, index) =>
      row(index + 1, {
        deliveryPersonId: driver.id,
        orderStatus: index === 0 ? "DELIVERED" : "DELIVERING",
      }));
    const logs = orders.map((order) => ({
      id: order.id,
      order,
      changedById: driver.id,
      createdAt: byTime("17:20:00"),
      fromStatus: "PREPARED",
      toStatus: "DELIVERING",
      typeNotification: "UPDATE_ORDER_STATUS",
    }));
    fixture(orders, [
      ...logs,
      { ...logs[0], id: 32, createdAt: byTime("17:40:00"), fromStatus: "DELIVERING", toStatus: "DELIVERED" },
    ]);

    const first = await getMyWork({ group: "done" });
    expect(first.matchedCount).toBe(31);
    expect(first.nextCursor).toBe(30);
    const second = await getMyWork({ group: "done", cursor: first.nextCursor! });
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((item) => item.orderId)).size).toBe(31);
    const oldest = await getMyWork({ group: "done", sort: "oldest" });
    const oldestNext = await getMyWork({ group: "done", sort: "oldest", cursor: oldest.nextCursor! });
    expect(oldest.items.map((item) => item.orderId)).not.toContain(1);
    expect(oldestNext.items).toMatchObject([{ orderId: 1, effect: "FINISH" }]);

    const filtered = await getMyWork({ group: "done", q: "BH-31" });
    expect(filtered.matchedCount).toBe(1);
    expect(filtered.counts.done).toBe(31);
  });

  it("reuses unfiltered matched, group and SLA counts", async () => {
    m.actor.mockResolvedValue(actor(31, "custom", baseOrder));
    fixture([]);

    const result = await getMyWork();

    expect(result.counts).toEqual({ needs: 0, waiting: 0, done: 0 });
    expect(result.matchedCount).toBe(0);
    expect(result.needsSla).toEqual({ overdue: 0, dueSoon: 0 });
    expect(m.count).toHaveBeenCalledTimes(5);
  });
  it("allows equal card counts only when every pending row is overdue, independent of pagination", async () => {
    m.actor.mockResolvedValue(coordinator);
    const pending = Array.from({ length: 51 }, (_, index) =>
      row(index + 1, { orderStatus: "CREATED", slaDeadline: byTime("17:00:00") }));
    fixture(pending);
    const allLate = await getMyWork({ sla: "overdue" });
    expect(allLate.counts.needs).toBe(51);
    expect(allLate.needsSla?.overdue).toBe(51);
    expect(allLate.matchedCount).toBe(51);
    expect(allLate.items).toHaveLength(30);

    fixture([...pending.slice(1), row(1, { orderStatus: "CREATED", slaDeadline: NOW })]);
    const onTime = await getMyWork({ sla: "overdue" });
    expect(onTime.counts.needs).toBe(51);
    expect(onTime.needsSla?.overdue).toBe(50);
    expect(onTime.matchedCount).toBe(50);
  });
  it("keeps mixed overdue and due-soon personal counts when reusing unfiltered SLA aggregates", async () => {
    m.actor.mockResolvedValue(coordinator);
    fixture([
      row(1, { orderStatus: "CREATED", slaDeadline: byTime("17:00:00") }),
      row(2, { orderStatus: "CREATED", slaDeadline: byTime("19:00:00") }),
      row(3, { orderStatus: "CREATED", slaDeadline: byTime("20:01:00") }),
    ]);

    const result = await getMyWork();

    expect(result.needsSla).toEqual({ overdue: 1, dueSoon: 1 });
    expect(result.counts.needs).toBe(3);
  });
  it("keeps the old queue usable without a monitoring grant or deadline side channel", async () => {
    m.actor.mockResolvedValue(actor(9, "warehouse", [P.VIEW, P.UPLOAD_RECEIPT]));
    fixture([row(1, { productionCases: [pc(1, "PULLING")] }), row(2, { productionCases: [pc(2, "CUT_ORDER_CREATED")] })]);
    const result = await getMyWork({ cursor: 2 });
    expect(result.cursorReset).toBe(true);
    expect(result.items).toEqual([{
      key: "order-1", orderId: 1, orderCode: "BH-1", group: "needs", stage: "PULLING",
      responsibility: "department", sla: "unavailable", targetTask: "stock",
      identity: { primary: null, secondary: { kind: "cycle", value: "1" } },
    }]);
    expect(result.needsSla).toBeNull();
    expect(m.find.mock.calls.some(([query]) => query.orderBy && JSON.stringify(query.orderBy) === JSON.stringify([{ createdAt: "desc" }, { id: "desc" }]))).toBe(true);
    expect(m.find.mock.calls.some(([query]) => query.orderBy && query.select.slaDeadline === false)).toBe(true);
    expect((await getMyWork({ sla: "due-soon" })).matchedCount).toBe(0);
    await expect(getDashboardWork()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("shows personal SLA when warehouse has the dashboard grant", async () => {
    m.actor.mockResolvedValue(actor(9, "warehouse", [P.VIEW, P.DASHBOARD_VIEW, P.CONFIRM_WAREHOUSE_RECEIPT]));
    fixture([row(1, { productionCases: [pc(1, "PULLING")], slaDeadline: byTime("17:00:00") })]);

    const overdue = await getMyWork({ sla: "overdue" });

    expect(overdue.needsSla).toEqual({ overdue: 1, dueSoon: 0 });
    expect(overdue.matchedCount).toBe(1);
    expect(overdue.items).toHaveLength(1);
  });
  it("separates ordinary preparation from stock-ready confirmation and protects the assigned driver", async () => {
    const dispatched = { deliveryAddress: "123 Lê Lợi", vehicleInfo: "Xe tải 1" };
    fixture([row(1, { orderStatus: "PREPARING", ...dispatched, deliveryPersonId: 99 }),
      row(2, { orderStatus: "STOCK_READY", productionCases: [pc(2, "STOCK_READY")], ...dispatched, deliveryPersonId: 99 }),
      row(3, { orderStatus: "PREPARED", ...dispatched, deliveryPersonId: driver.id })]);
    m.actor.mockResolvedValueOnce(coordinator).mockResolvedValueOnce(driver).mockResolvedValueOnce({ ...driver, id: 22 });
    expect((await getMyWork()).items.map(item => item.group === "needs" ? item.stage : null)).toEqual(["PREPARING", "STOCK_READY"]);
    expect((await getMyWork()).items).toMatchObject([{ orderId: 3, stage: "START" }]);
    expect((await getMyWork()).items).toEqual([]);
  });

  it("includes all open orders missing dispatch info in coordinator personal needs and falls back to openDetail when multiple rules match", async () => {
    m.actor.mockResolvedValue(coordinator);
    fixture([
      row(1, { orderStatus: "NO_STOCK", productionCases: [pc(1, "AWAITING_CUT_ORDER")] }),
      row(2, { orderStatus: "CUT_ORDER_CREATED", productionCases: [pc(2, "CUT_ORDER_CREATED")], deliveryPersonId: driver.id, deliveryAddress: "123 Lê Lợi", vehicleInfo: "" }),
      row(3, { orderStatus: "PREPARING", deliveryPersonId: driver.id, deliveryAddress: "", vehicleInfo: "Xe 1" }),
      row(4, { orderStatus: "STOCK_READY", productionCases: [pc(4, "STOCK_READY")], deliveryPersonId: driver.id, deliveryAddress: "123 Lê Lợi", vehicleInfo: null }),
      row(5, { orderStatus: "DELIVERING", orderDelivery: "DELIVERY", deliveryPersonId: coordinator.id, deliveryAddress: "123 Lê Lợi", vehicleInfo: null }),
      row(6, { orderStatus: "DELIVERING", orderDelivery: "DELIVERY", deliveryPersonId: driver.id, deliveryAddress: "123 Lê Lợi", vehicleInfo: null }),
      row(7, { orderStatus: "PREPARED", orderDelivery: "SELF_PICKUP", deliveryPersonId: driver.id, deliveryAddress: null, vehicleInfo: null, createdById: coordinator.id }),
      row(8, { orderStatus: "PREPARED", orderDelivery: "SELF_PICKUP", deliveryPersonId: null, deliveryAddress: "Không cần", vehicleInfo: "Không cần" }),
      row(9, { orderStatus: "DELIVERED", deliveryPersonId: null }),
      row(10, { orderStatus: "CANCELLED", deliveryPersonId: null }),
    ]);

    const needs = await getMyWork({ group: "needs" });
    const byId = new Map(needs.items.map((item) => [item.orderId, item]));
    expect(needs.counts).toEqual({ needs: 7, waiting: 0, done: 0 });
    expect(byId.get(1)).toMatchObject({ stage: "DISPATCH", targetTask: "dispatch" });
    expect(byId.get(2)).toMatchObject({ stage: "DISPATCH", targetTask: "dispatch" });
    expect(byId.get(3)).toMatchObject({ stage: "DISPATCH", targetTask: null, openDetail: true });
    expect(byId.get(4)).toMatchObject({ stage: "DISPATCH", targetTask: null, openDetail: true });
    expect(byId.get(5)).toMatchObject({ stage: "FINISH", targetTask: null, openDetail: true });
    expect(byId.get(6)).toMatchObject({ stage: "DISPATCH", targetTask: "dispatch" });
    expect(byId.get(8)).toMatchObject({ stage: "DISPATCH", targetTask: "dispatch" });
    expect(byId.has(7)).toBe(false);
    expect(byId.has(9)).toBe(false);
    expect(byId.has(10)).toBe(false);

    const waiting = await getMyWork({ group: "waiting" });
    expect(waiting.items).toEqual([]);

    const overview = await getDashboardWork({ group: "needs" });
    expect(overview.items.map((item) => [item.orderId, item.stage])).toEqual([
      [4, "STOCK_READY"],
      [5, "FINISH"],
      [8, "DISPATCH"],
    ]);
  });

  it("uses only the intended secondary identity field for preparation, pickup and finish", async () => {
    const identityReader = actor(21, "coordinator", [...baseOrder, O.CREATE, O.VIEW_ENTIRE, O.UPDATE_INFOR, O.UPDATE_DELIVERY, O.UPDATE_STATUS]);
    m.actor.mockResolvedValue(identityReader);
    fixture([
      row(1, { createdById: identityReader.id, orderStatus: "PREPARING", orderType: "URGENT", deliveryPersonId: identityReader.id, deliveryAddress: "Old address", vehicleInfo: "Xe 1", dispatchNote: "Prep note" }),
      row(2, { createdById: identityReader.id, orderStatus: "PREPARED", orderDelivery: "SELF_PICKUP", deliveryPersonId: identityReader.id, deliveryAddress: null, dispatchNote: "Pickup note" }),
      row(3, { createdById: identityReader.id, orderStatus: "DELIVERING", orderDelivery: "DELIVERY", deliveryPersonId: identityReader.id, deliveryAddress: "Finish address", vehicleInfo: "Xe 1", dispatchNote: "Finish note" }),
    ]);

    const result = await getMyWork();
    const byOrder = new Map(result.items.map((item) => [item.orderId, item]));

    expect(byOrder.get(1)?.identity).toEqual({
      primary: { kind: "customer", value: "fixture PII" },
      secondary: { kind: "dispatchNote", value: "Prep note" },
    });
    expect(byOrder.get(2)?.identity).toEqual({
      primary: { kind: "customer", value: "fixture PII" },
      secondary: { kind: "dispatchNote", value: "Pickup note" },
    });
    expect(byOrder.get(3)?.identity).toEqual({
      primary: { kind: "customer", value: "fixture PII" },
      secondary: { kind: "address", value: "Finish address" },
    });
  });
  it("re-evaluates the seller, legacy orders and revoked grants on every read", async () => {
    fixture([row(1), row(2, { productionCases: [pc(2, "AWAITING_CUT_ORDER")] })]);
    m.actor.mockResolvedValueOnce(salesA).mockResolvedValueOnce(salesB).mockResolvedValueOnce(actor(3, "sales", []));
    expect((await getMyWork()).counts.needs).toBe(2);
    expect((await getMyWork()).counts.needs).toBe(0);
    await expect(getMyWork()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("shows only NO_STOCK orders awaiting cut order in procurement personal waiting", async () => {
    const pastLog = { changedById: procurement.id, typeNotification: "UPDATE_ORDER_STATUS", toStatus: "PULLING" };
    fixture([
      row(1, { orderStatus: "CREATED" }),
      row(2, { orderStatus: "NO_STOCK", productionCases: [pc(2, "AWAITING_CUT_ORDER")] }),
      row(3, { orderStatus: "NO_STOCK" }),
      row(4, { orderStatus: "CUT_ORDER_CREATED", productionCases: [pc(4, "CUT_ORDER_CREATED", 1, null, "PULLING")] }),
      row(5, { orderStatus: "CUT_ORDER_CREATED", productionCases: [pc(5, "CUT_ORDER_CREATED", 1, null, "CUTTING")] }),
      row(6, { orderStatus: "CUTTING", productionCases: [pc(6, "CUTTING")] }),
      row(7, { orderStatus: "PULLING", productionCases: [pc(7, "PULLING")], statusLogs: [pastLog] }),
      row(8, { orderStatus: "STOCK_READY", productionCases: [pc(8, "STOCK_READY")], statusLogs: [pastLog] }),
      row(9, { orderStatus: "DELIVERED", productionCases: [pc(9, "STOCK_READY", 1, NOW)] }),
    ]);

    m.actor.mockResolvedValue(procurement);
    const waiting = await getMyWork({ group: "waiting" });
    expect(waiting.counts).toEqual({ needs: 1, waiting: 2, done: 0 });
    expect(waiting.items.map((item) => [item.orderId, item.group === "waiting" ? item.stage : null])).toEqual([
      [2, "AWAITING_CUT_ORDER"],
      [3, "AWAITING_CUT_ORDER"],
    ]);
    expect(waiting.stageCounts).toEqual({ AWAITING_CUT_ORDER: 2 });
    const byStage = await getMyWork({ group: "waiting", stage: "AWAITING_CUT_ORDER" });
    expect(byStage.matchedCount).toBe(2);
    expect(byStage.items.map(({ orderId }) => orderId)).toEqual([2, 3]);

    // Fails closed without START_PULLING or PRODUCTION.VIEW
    m.actor.mockResolvedValue(actor(8, "procurement", [P.VIEW, P.DASHBOARD_VIEW, ...baseOrder, O.VIEW_ENTIRE]));
    expect((await getMyWork({ group: "waiting" })).counts.waiting).toBe(0);
    m.actor.mockResolvedValue(actor(8, "procurement", [P.START_PULLING, ...baseOrder, O.VIEW_ENTIRE]));
    expect((await getMyWork({ group: "waiting" })).counts.waiting).toBe(0);
  });

  it("shows only AWAITING_CUT_ORDER and CUT_ORDER_PULLING in warehouse personal waiting without leaking cut order text", async () => {
    const pastLog = { changedById: warehouse.id, typeNotification: "UPDATE_ORDER_STATUS", toStatus: "STOCK_READY" };
    const seededWarehouse = actor(9, "warehouse", [P.VIEW, P.DASHBOARD_VIEW, P.UPLOAD_RECEIPT, P.CONFIRM_WAREHOUSE_RECEIPT, ...baseOrder, O.VIEW_ENTIRE]);
    fixture([
      row(1, { orderStatus: "CREATED" }),
      row(2, { orderStatus: "NO_STOCK", productionCases: [pc(2, "AWAITING_CUT_ORDER")] }),
      row(3, { orderStatus: "NO_STOCK" }),
      row(4, {
        orderStatus: "CUT_ORDER_CREATED",
        productionCases: [{ ...pc(4, "CUT_ORDER_CREATED", 1, null, "PULLING"), cutOrderText: "SECRET CUT", requestedSlaText: "SECRET SLA" }],
      }),
      row(5, { orderStatus: "CUT_ORDER_CREATED", productionCases: [pc(5, "CUT_ORDER_CREATED", 1, null, "CUTTING")] }),
      row(6, { orderStatus: "CUTTING", productionCases: [pc(6, "CUTTING")] }),
      row(7, { orderStatus: "PULLING", productionCases: [pc(7, "PULLING")] }),
      row(8, { orderStatus: "STOCK_READY", productionCases: [pc(8, "STOCK_READY")], statusLogs: [pastLog] }),
      row(9, { orderStatus: "PREPARING" }),
    ]);

    m.actor.mockResolvedValue(seededWarehouse);
    const waiting = await getMyWork({ group: "waiting" });
    expect(waiting.counts).toEqual({ needs: 1, waiting: 3, done: 0 });
    expect(waiting.items.map((item) => [item.orderId, item.group === "waiting" ? item.stage : null])).toEqual([
      [2, "AWAITING_CUT_ORDER"],
      [3, "AWAITING_CUT_ORDER"],
      [4, "CUT_ORDER_PULLING"],
    ]);
    expect(waiting.stageCounts).toEqual({ AWAITING_CUT_ORDER: 2, CUT_ORDER_PULLING: 1 });
    expect(JSON.stringify(waiting)).not.toContain("SECRET CUT");
    expect(JSON.stringify(waiting)).not.toContain("SECRET SLA");

    const pullingOnly = await getMyWork({ group: "waiting", stage: "CUT_ORDER_PULLING" });
    expect(pullingOnly.matchedCount).toBe(1);
    expect(pullingOnly.items.map(({ orderId }) => orderId)).toEqual([4]);

    // Fails closed without warehouse write permissions
    m.actor.mockResolvedValue(actor(9, "warehouse", [P.VIEW, P.DASHBOARD_VIEW, ...baseOrder, O.VIEW_ENTIRE]));
    expect((await getMyWork({ group: "waiting" })).counts.waiting).toBe(0);
  });

  it("hides completed and conditional-branch orders from sales, read-only and coordinator personal waiting", async () => {
    const dispatched = { deliveryPersonId: driver.id, deliveryAddress: "123 Lê Lợi", vehicleInfo: "Xe 1" };
    fixture([
      row(1, { orderStatus: "CREATED", createdById: salesA.id }),
      row(2, { orderStatus: "NO_STOCK", createdById: salesA.id, productionCases: [pc(2, "AWAITING_CUT_ORDER")], ...dispatched }),
      row(3, { orderStatus: "CUT_ORDER_CREATED", createdById: salesA.id, productionCases: [pc(3, "CUT_ORDER_CREATED", 1, null, "PULLING")], ...dispatched }),
      row(4, { orderStatus: "PULLING", createdById: salesA.id, productionCases: [pc(4, "PULLING")], ...dispatched }),
      row(5, { orderStatus: "PREPARED", createdById: salesA.id, ...dispatched }),
      row(6, { orderStatus: "DELIVERING", createdById: salesA.id, ...dispatched }),
      row(7, { orderStatus: "PREPARED", orderDelivery: "SELF_PICKUP", createdById: coordinator.id, ...dispatched }),
      row(8, { orderStatus: "DELIVERING", orderDelivery: "DELIVERY", createdById: coordinator.id, ...dispatched }),
    ]);

    m.actor.mockResolvedValue(salesA);
    const salesWork = await getMyWork({ group: "waiting" });
    expect(salesWork.counts).toEqual({ needs: 1, waiting: 0, done: 0 });
    expect(salesWork.items).toEqual([]);

    const readOnly = actor(31, "accountant", [...baseOrder, O.VIEW_ENTIRE, PERMISSIONS.PAYMENT.APPROVE]);
    m.actor.mockResolvedValue(readOnly);
    expect((await getMyWork({ group: "waiting" })).counts.waiting).toBe(0);

    m.actor.mockResolvedValue(coordinator);
    const coordWaiting = await getMyWork({ group: "waiting" });
    expect(coordWaiting.items.map((item) => [item.orderId, item.group === "waiting" ? item.stage : null])).toEqual([
      [2, "AWAITING_CUT_ORDER"],
      [3, "CUT_ORDER_PULLING"],
      [4, "PULLING"],
    ]);
    expect(coordWaiting.stageCounts).toEqual({ AWAITING_CUT_ORDER: 1, CUT_ORDER_PULLING: 1, PULLING: 1 });
  });

  it("shows assigned driver their future orders across open stages and excludes unassigned or other drivers' orders", async () => {
    fixture([
      row(1, { orderStatus: "CREATED", deliveryPersonId: driver.id }),
      row(2, { orderStatus: "NO_STOCK", productionCases: [pc(2, "AWAITING_CUT_ORDER")], deliveryPersonId: driver.id }),
      row(3, { orderStatus: "CUTTING", productionCases: [pc(3, "CUTTING")], deliveryPersonId: driver.id }),
      row(4, { orderStatus: "PREPARING", orderDelivery: "SELF_PICKUP", deliveryPersonId: driver.id }),
      row(5, { orderStatus: "PREPARED", deliveryPersonId: driver.id }),
      row(6, { orderStatus: "PREPARING", deliveryPersonId: null }),
      row(7, { orderStatus: "PREPARING", deliveryPersonId: 22 }),
    ]);

    m.actor.mockResolvedValue(driver);
    const waiting = await getMyWork({ group: "waiting" });
    // Driver with UPDATE_STATUS + UPDATE_DELIVERY already has rows 1 (CREATED),
    // 4 (PREPARING) and 5 (PREPARED) in needs; rows 2 and 3 wait in production.
    expect(waiting.counts).toEqual({ needs: 3, waiting: 2, done: 0 });
    expect(waiting.items.map((item) => [item.orderId, item.group === "waiting" ? item.stage : null])).toEqual([
      [2, "AWAITING_CUT_ORDER"],
      [3, "CUTTING"],
    ]);
    expect(waiting.stageCounts).toEqual({
      AWAITING_CUT_ORDER: 1,
      CUT_ORDER_CUTTING: 0,
      CUT_ORDER_PULLING: 0,
      CUTTING: 1,
      PULLING: 0,
    });
  });

  it("keeps production personal waiting scoped to own orders for custom roles without activeStages", async () => {
    const customCoordinator = actor(50, "coordinator", [...baseOrder, P.VIEW, P.START_CUTTING]);
    fixture([
      row(1, { orderStatus: "NO_STOCK", createdById: 50, productionCases: [pc(1, "AWAITING_CUT_ORDER")] }),
      row(2, { orderStatus: "NO_STOCK", createdById: 99, productionCases: [pc(2, "AWAITING_CUT_ORDER")] }),
    ]);

    m.actor.mockResolvedValue(customCoordinator);
    const waiting = await getMyWork({ group: "waiting" });
    expect(waiting.items.map((item) => [item.orderId, item.group === "waiting" ? item.stage : null])).toEqual([[1, "AWAITING_CUT_ORDER"]]);
  });
});

describe("dashboard work public adapter", () => {
  it("denies either grant alone before DB reads and does not reuse earlier authorization", async () => {
    m.actor.mockResolvedValueOnce(warehouse).mockResolvedValueOnce({ ...warehouse, permissions: [P.VIEW] })
      .mockResolvedValueOnce({ ...warehouse, permissions: [P.DASHBOARD_VIEW] });
    await getDashboardWork();
    expect(m.logs).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(m.logs.mock.calls[0][0].where)).toContain("CUT_ORDER_CREATED");
    expect(JSON.stringify(m.logs.mock.calls[0][0].where)).not.toContain("DELIVERING");
    vi.clearAllMocks();
    for (const group of ["waiting", "done"] as const) await expect(getDashboardWork({ group, q: "BH" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(m.find).not.toHaveBeenCalled(); expect(m.count).not.toHaveBeenCalled();
    expect(m.logs).not.toHaveBeenCalled();
  });

  it.each([
    [coordinator, "CREATED", row(10, { orderStatus: "CREATED" })],
    [salesA, "AWAITING_CUT_ORDER", row(10)],
    [salesA, "AWAITING_CUT_ORDER", row(10, { productionCases: [pc(10, "AWAITING_CUT_ORDER")] })],
    [coordinator, "CUT_ORDER_CUTTING", row(10, { orderStatus: "CUT_ORDER_CREATED", productionCases: [pc(10, "CUT_ORDER_CREATED", 1, null, "CUTTING")] })],
    [coordinator, "CUTTING", row(10, { orderStatus: "CUTTING", productionCases: [pc(10, "CUTTING")] })],
    [procurement, "CUT_ORDER_PULLING", row(10, { orderStatus: "CUT_ORDER_CREATED", productionCases: [pc(10, "CUT_ORDER_CREATED", 1, null, "PULLING")] })],
    [warehouse, "PULLING", row(10, { productionCases: [pc(10, "PULLING")] })],
    [coordinator, "STOCK_READY", row(10, { orderStatus: "STOCK_READY", productionCases: [pc(10, "STOCK_READY")] })],
  ])("selects its responsibility for $roleSlug with independent write grants", async (who, stage, order) => {
    m.actor.mockResolvedValue(who);
    fixture([order]);
    const result = await getDashboardWork();
    expect(result.items).toMatchObject([{ orderId: 10, stage }]);
    expect(result.counts.needs).toBe(1);
    expect(JSON.stringify(result)).not.toMatch(/slaDeadline|customerName|deliveryPersonId|Address|totalAmount|supplier|fixture PII/);
  });

  it("restricts delivery, finish and pickup to their assignee and blocks orders with unclosed production cases", async () => {
    const delivery = (id: number, person: number | null, fields?: Data) => row(id, {
      orderStatus: "PREPARED", deliveryPersonId: person, ...fields,
    });
    const selfPickup = delivery(5, driver.id, { orderDelivery: "SELF_PICKUP" });
    fixture([
      delivery(1, driver.id), delivery(2, 22), delivery(3, null),
      delivery(4, driver.id, { orderStatus: "DELIVERING", productionCases: [pc(4, "STOCK_READY", 1, NOW)] }), selfPickup,
      delivery(6, driver.id, { productionCases: [pc(6, "CUTTING")] }),
    ]);
    m.actor.mockResolvedValueOnce(driver).mockResolvedValueOnce({ ...driver, id: 22 }).mockResolvedValueOnce(coordinator);
    expect((await getDashboardWork()).items.map(({ orderId, stage }) => [orderId, stage])).toEqual([[1, "START"], [4, "FINISH"], [5, "PICKUP"]]);
    expect((await getDashboardWork()).items.map(({ orderId, stage }) => [orderId, stage])).toEqual([[2, "START"]]);
    const dispatch = await getDashboardWork();
    expect(dispatch.counts.needs).toBe(1);
    expect(dispatch.items.map(({ orderId, stage }) => [orderId, stage])).toEqual([[3, "DISPATCH"]]);
  });

  it("does not expose another owner's F02, or create writes for view-only/custom roles", async () => {
    fixture([row(1, { productionCases: [pc(1, "AWAITING_CUT_ORDER")] }), row(2, { orderStatus: "PREPARED" })]);
    m.actor.mockResolvedValueOnce(salesB).mockResolvedValueOnce(actor(3, "custom", [...baseOrder, P.VIEW]));
    expect((await getDashboardWork({ q: "BH-1" })).counts).toEqual({ needs: 0, waiting: 0, done: 0 });
    const readOnly = await getDashboardWork({ group: "waiting" });
    expect(readOnly.counts.needs).toBe(0);
    expect(readOnly.items).toMatchObject([{ orderId: 1, stage: "AWAITING_CUT_ORDER" }, { orderId: 2, stage: "DISPATCH" }]);
    expect(readOnly.items.every((item) => !item.caseId)).toBe(true);
  });

  it("shows waiting only for current scope and participation recorded in OrderStatusLog", async () => {
    const participantLog = { changedById: warehouse.id, typeNotification: "UPDATE_ORDER_STATUS", toStatus: "STOCK_READY" };
    fixture([
      row(1, { productionCases: [pc(1, "STOCK_READY", 2, null)], statusLogs: [participantLog] }),
      row(2, { productionCases: [pc(2, "STOCK_READY", 2)] }),
      row(3, { productionCases: [pc(3, "CUT_ORDER_CREATED", 1, null)], statusLogs: [participantLog] }),
      row(4, { productionCases: [pc(4, "PULLING")] }),
    ]);
    m.actor.mockResolvedValue(warehouse);
    const result = await getDashboardWork({ group: "waiting", q: "bH-" });
    expect(result.items).toMatchObject([{ orderId: 1, stage: "STOCK_READY" }]);
    expect(result.counts).toEqual({ needs: 1, waiting: 1, done: 0 });
    expect(result.stageCounts.STOCK_READY).toBe(1);
  });

  it("does not use a warehouse actor's order grant as a shortcut into production work or history", async () => {
    const warehouseWithOrder = { ...warehouse, permissions: [P.VIEW, P.CONFIRM_WAREHOUSE_RECEIPT, ...baseOrder, O.VIEW_ENTIRE] };
    m.actor.mockResolvedValue(warehouseWithOrder);
    fixture([row(1, { createdById: warehouse.id, productionCases: [pc(1, "PULLING")] })]);
    for (const group of ["needs", "waiting", "done"] as const) {
      const data = await getDashboardWork({ group, q: "BH-1" });
      expect(data.items).toEqual([]);
      expect(data.counts).toEqual({ needs: 0, waiting: 0, done: 0 });
    }
    expect(m.logs).toHaveBeenCalled();
    expect(m.logs.mock.calls.every(([arg]) => !JSON.stringify(arg.where).includes("CUT_ORDER_CREATED"))).toBe(true);
  });

  it("filters literal substring in the entire eligible set, paginates by deadline then ID and ignores unauthorized cursors", async () => {
    m.actor.mockResolvedValue(driver);
    const job = (id: number, fields?: Data) => row(id, { orderStatus: "PREPARED", deliveryPersonId: driver.id, ...fields });
    fixture([
      ...Array.from({ length: 33 }, (_, index) => job(index + 1, { orderCode: `Bc%-${index + 1}` })),
      job(41, { orderCode: "BCx-no-match", slaDeadline: byTime("17:00:00") }),
      job(42, { orderCode: "BC%-hidden", deliveryPersonId: 22, slaDeadline: byTime("20:00:00") }),
      job(43, { orderCode: "BC%-early", slaDeadline: byTime("17:00:00") }),
    ]);
    const first = await getDashboardWork({ q: " bc% " });
    expect(first.matchedCount).toBe(34);
    expect(first.items[0].orderId).toBe(43);
    expect(first.nextCursor).toBe(29);
    expect(JSON.stringify(m.find.mock.calls[0][0].where)).not.toContain("createdAt");
    expect((await getDashboardWork({ q: "bc%", cursor: first.nextCursor! })).items.map((item) => item.orderId)).toEqual([30, 31, 32, 33]);
    expect((await getDashboardWork({ q: "bc%", cursor: 42 })).items).toEqual(first.items);
  });

  it("classifies exact inclusive SLA edges and count/list use the same captured now", async () => {
    const deadlines = [byTime("17:59:59.999"), NOW, byTime("20:00:00"), byTime("20:00:00.001")];
    fixture(deadlines.map((slaDeadline, i) => row(i + 1, { slaDeadline, orderStatus: "PREPARED", deliveryPersonId: driver.id })));
    m.actor.mockResolvedValue(driver);
    const result = await getDashboardWork({ sla: "due-soon" });
    expect(result.items.map((item) => item.orderId)).toEqual([2, 3]);
    expect(result.slaCounts).toEqual({ overdue: 1, "due-soon": 2, "outside-window": 1, unavailable: 0 });
    expect(result.matchedCount).toBe(2);
    expect(dashboardSlaGroup(null, NOW)).toBe("unavailable");
  });

  it("reads the actor's real effects since midnight VN from OrderStatusLog, skipping old cycles and note-only logs", async () => {
    m.actor.mockResolvedValue(coordinator);
    const current = row(1, { orderStatus: "STOCK_READY", productionCases: [pc(1, "STOCK_READY")] });
    const old = row(2, { productionCases: [pc(2, "STOCK_READY", 1, NOW), { ...pc(2, "STOCK_READY", 2), createdAt: byTime("17:30:00") }], orderStatus: "STOCK_READY" });
    const log = (id: number, fields: Data = {}) => ({
      id, order: current, changedById: coordinator.id, createdAt: byTime("17:20:00"), fromStatus: "CUTTING", toStatus: "STOCK_READY",
      typeNotification: "UPDATE_ORDER_STATUS", oldDeliveryPersonId: null, newDeliveryPersonId: null, ...fields,
    });
    fixture([current, old], [
      log(10, { fromStatus: "CREATED", toStatus: "NO_STOCK", createdAt: byTime("17:00:00") }),
      log(11, { fromStatus: "CUTTING", toStatus: "STOCK_READY", createdAt: byTime("17:20:00") }),
      log(12, { fromStatus: "CREATED", toStatus: "NO_STOCK", createdAt: byTime("16:59:59.999") }),
      log(13, { order: old, fromStatus: "CREATED", toStatus: "NO_STOCK", createdAt: byTime("17:25:00") }),
      log(14, { fromStatus: "CUTTING", toStatus: "STOCK_READY", createdAt: byTime("17:30:00"), changedById: warehouse.id }),
      log(2, { typeNotification: "UPDATE_DELIVERY_INFO" }),
      log(3, { createdAt: byTime("17:30:00"), typeNotification: "UPDATE_DELIVERY_INFO", newDeliveryPersonId: 21 }),
      log(4, { fromStatus: "PREPARED", toStatus: "DELIVERING", changedById: driver.id }),
      log(5, { order: old, typeNotification: "UPDATE_DELIVERY_PERSON", newDeliveryPersonId: 23 }),
    ]);
    const result = await getDashboardWork({ group: "done", q: "BH" });
    expect(result.items.map(({ effect }) => effect)).toEqual(["ASSIGNMENT", "FINISH_CUTTING", "MARK_NO_STOCK"]);
    expect(result.counts).toEqual({ needs: 2, waiting: 0, done: 3 });
    expect(JSON.stringify(m.logs.mock.calls[0][0].where)).toContain('"lt":"2027-01-01T17:00:00.000Z"');

    const personal = await getMyWork({ group: "done", q: "BH" });
    expect(personal.items).toMatchObject([{ orderId: 1, effect: "ASSIGNMENT" }]);
    expect(personal.matchedCount).toBe(1);
    expect(personal.counts.done).toBe(1);
  });

  it("keeps delivered orders and closed latest production cycles in done history for every role", async () => {
    const closedCase = {
      ...pc(1, "STOCK_READY", 1, byTime("17:40:00")),
      cutOrderText: "Lệnh cắt #1",
      requestedSlaText: "Trước 18h",
      supplier: { name: "NCC A" },
    };
    const delivered = row(1, {
      orderStatus: "DELIVERED",
      orderDelivery: "DELIVERY",
      deliveryAddress: "123 Lê Lợi",
      dispatchNote: "Gọi trước khi giao",
      createdById: salesA.id,
      deliveryPersonId: driver.id,
      productionCases: [closedCase],
    });
    const deliveredPickup = row(2, {
      orderStatus: "DELIVERED",
      orderDelivery: "SELF_PICKUP",
      dispatchNote: "Khách lấy cổng sau",
      createdById: salesA.id,
      deliveryPersonId: driver.id,
      productionCases: [],
    });
    const makeLog = (id: number, fields: Data) => ({
      id, order: delivered, changedById: coordinator.id, createdAt: byTime("17:45:00"),
      fromStatus: "PREPARING", toStatus: "PREPARED", typeNotification: "UPDATE_ORDER_STATUS",
      oldDeliveryPersonId: null, newDeliveryPersonId: null, ...fields,
    });
    fixture([delivered, deliveredPickup], [
      makeLog(101, { fromStatus: "CREATED", toStatus: "NO_STOCK", changedById: coordinator.id, createdAt: byTime("17:05:00") }),
      makeLog(102, { fromStatus: "NO_STOCK", toStatus: "CUT_ORDER_CREATED", changedById: salesA.id, createdAt: byTime("17:10:00") }),
      makeLog(103, { fromStatus: "CUT_ORDER_CREATED", toStatus: "PULLING", changedById: procurement.id, createdAt: byTime("17:15:00") }),
      makeLog(104, { fromStatus: "PULLING", toStatus: "STOCK_READY", changedById: warehouse.id, createdAt: byTime("17:20:00") }),
      makeLog(105, { fromStatus: "CUTTING", toStatus: "STOCK_READY", changedById: coordinator.id, createdAt: byTime("17:30:00") }),
      makeLog(1, { createdAt: byTime("17:45:00") }),
      makeLog(2, { changedById: driver.id, createdAt: byTime("17:55:00"), fromStatus: "DELIVERING", toStatus: "DELIVERED" }),
      makeLog(3, { order: deliveredPickup, changedById: driver.id, createdAt: byTime("17:58:00"), fromStatus: "PREPARED", toStatus: "DELIVERED" }),
    ]);

    m.actor.mockResolvedValue(driver);
    const driverDone = await getMyWork({ group: "done" });
    expect(driverDone.counts).toEqual({ needs: 0, waiting: 0, done: 2 });
    expect(driverDone.items).toMatchObject([
      { orderId: 2, effect: "PICKUP", identity: { primary: { kind: "customer" }, secondary: { kind: "dispatchNote", value: "Khách lấy cổng sau" } } },
      { orderId: 1, effect: "FINISH", identity: { primary: { kind: "customer" }, secondary: { kind: "address", value: "123 Lê Lợi" } } },
    ]);

    m.actor.mockResolvedValue(coordinator);
    const coordinatorDone = await getMyWork({ group: "done" });
    expect(coordinatorDone.counts).toEqual({ needs: 0, waiting: 0, done: 1 });
    expect(coordinatorDone.items).toMatchObject([
      { orderId: 1, effect: "PREPARED", identity: { primary: { kind: "customer" }, secondary: { kind: "dispatchNote", value: "Gọi trước khi giao" } } },
    ]);
    const coordinatorOverview = await getDashboardWork({ group: "done" });
    expect(coordinatorOverview.counts).toEqual({ needs: 0, waiting: 0, done: 2 });
    expect(coordinatorOverview.items.map(({ effect }) => effect)).toEqual(["FINISH_CUTTING", "MARK_NO_STOCK"]);

    m.actor.mockResolvedValue(salesA);
    const salesDone = await getMyWork({ group: "done" });
    expect(salesDone.counts).toEqual({ needs: 0, waiting: 0, done: 1 });
    expect(salesDone.items).toMatchObject([
      { orderId: 1, effect: "CREATE_CUT_ORDER", identity: { primary: { kind: "customer" }, secondary: { kind: "originalDeadline" } } },
    ]);

    m.actor.mockResolvedValue(salesB);
    expect((await getMyWork({ group: "done" })).counts.done).toBe(0);

    m.actor.mockResolvedValue(procurement);
    const procurementDone = await getMyWork({ group: "done" });
    expect(procurementDone.counts).toEqual({ needs: 0, waiting: 0, done: 1 });
    expect(procurementDone.items).toMatchObject([
      { orderId: 1, effect: "START_PULLING", identity: { primary: { kind: "cutOrder", value: "Lệnh cắt #1" }, secondary: { kind: "requestedSla", value: "Trước 18h" } } },
    ]);

    m.actor.mockResolvedValue(warehouse);
    const warehouseDone = await getMyWork({ group: "done" });
    expect(warehouseDone.counts).toEqual({ needs: 0, waiting: 0, done: 1 });
    expect(warehouseDone.items).toMatchObject([
      { orderId: 1, effect: "CONFIRM_WAREHOUSE_RECEIPT", identity: { primary: { kind: "cutOrder", value: "Lệnh cắt #1" }, secondary: { kind: "requestedSla", value: "Trước 18h" } } },
    ]);

    m.actor.mockResolvedValue(warehouse);
    expect((await getDashboardWork({ group: "done" })).counts).toEqual({ needs: 0, waiting: 0, done: 1 });
    expect((await getDashboardWork({ group: "needs" })).counts).toEqual({ needs: 0, waiting: 0, done: 1 });
  });

  it("includes open complaints in Warehouse and Sales MyWork needs, waiting and done", async () => {
    m.enableComplaintDb = true;
    const C = PERMISSIONS.COMPLAINT;
    const warehouseWithComplaints = actor(9, "warehouse", [
      ...baseOrder,
      P.VIEW,
      P.DASHBOARD_VIEW,
      P.CONFIRM_WAREHOUSE_RECEIPT,
      C.VIEW,
      C.REVIEW,
      C.CANCEL,
    ]);
    const salesWithComplaints = actor(3, "sales", [
      ...baseOrder,
      O.CREATE,
      P.VIEW,
      P.CREATE_CUT_ORDER,
      C.VIEW,
      C.CREATE,
      C.UPDATE,
      C.CLOSE,
      C.CANCEL,
    ]);

    const complaints: Data[] = [
      {
        id: 11,
        code: "KN1",
        status: "CREATED",
        note: "Giao thiếu 2 cuộn",
        resolutionNote: null,
        updatedAt: byTime("17:10:00"),
        order: { id: 200, orderCode: "BH00002", customerName: "Khách Minh Phát", createdById: 3 },
      },
      {
        id: 12,
        code: "KN2",
        status: "INVESTIGATING",
        note: "Hàng bị xước mép",
        resolutionNote: null,
        updatedAt: byTime("17:20:00"),
        order: { id: 201, orderCode: "BH00003", customerName: "Khách An Khang", createdById: 3 },
      },
      {
        id: 13,
        code: "KN1",
        status: "INFORMED",
        note: "Khách báo sai quy cách",
        resolutionNote: "Kho kiểm tra đúng chuẩn đơn đặt",
        updatedAt: byTime("17:30:00"),
        order: { id: 202, orderCode: "BH00004", customerName: "Khách Tân Tiến", createdById: 3 },
      },
    ];
    const complaintLogs: Data[] = [
      {
        id: 501,
        complaintId: 12,
        actorId: 9,
        action: "STATUS_CHANGED",
        toStatus: "INVESTIGATING",
        note: "Kho đã tiếp nhận kiểm tra",
        createdAt: byTime("17:20:00"),
        complaint: complaints[1],
      },
    ];

    m.complaintCount.mockImplementation(({ where }: { where: Data }) =>
      complaints.filter((item) => matches(item, where)).length,
    );
    m.complaintFind.mockImplementation(({ where }: { where: Data }) =>
      complaints.filter((item) => matches(item, where)),
    );
    m.complaintFirst.mockImplementation(({ where }: { where: Data }) =>
      complaints.find((item) => matches(item, where)) ?? null,
    );
    m.complaintLogs.mockImplementation(({ where }: { where: Data }) =>
      complaintLogs.filter((log) => matches(log, where)),
    );

    // Warehouse sees CREATED + INVESTIGATING in needs, and today's accept in done
    m.actor.mockResolvedValue(warehouseWithComplaints);
    const whNeeds = await getMyWork({ group: "needs" });
    expect(whNeeds.counts).toEqual({ needs: 2, waiting: 0, done: 1 });
    expect(whNeeds.stageCounts).toMatchObject({
      COMPLAINT_CREATED: 1,
      COMPLAINT_INVESTIGATING: 1,
    });
    expect(whNeeds.items).toMatchObject([
      {
        key: "complaint-11",
        orderId: 200,
        orderCode: "BH00002 · KN1",
        stage: "COMPLAINT_CREATED",
        complaintTarget: { complaintId: 11, complaintCode: "KN1", task: "accept" },
      },
      {
        key: "complaint-12",
        orderId: 201,
        orderCode: "BH00003 · KN2",
        stage: "COMPLAINT_INVESTIGATING",
        complaintTarget: { complaintId: 12, complaintCode: "KN2", task: "decide" },
      },
    ]);

    const whDone = await getMyWork({ group: "done" });
    expect(whDone.items).toMatchObject([
      {
        key: "c-501",
        orderId: 201,
        orderCode: "BH00003 · KN2",
        effect: "COMPLAINT_ACCEPT",
      },
    ]);

    // Sales sees INFORMED in needs, and CREATED + INVESTIGATING of own orders in waiting
    m.actor.mockResolvedValue(salesWithComplaints);
    const salesNeeds = await getMyWork({ group: "needs" });
    expect(salesNeeds.counts).toEqual({ needs: 1, waiting: 2, done: 0 });
    expect(salesNeeds.items).toMatchObject([
      {
        key: "complaint-13",
        orderId: 202,
        orderCode: "BH00004 · KN1",
        stage: "COMPLAINT_INFORMED",
        complaintTarget: { complaintId: 13, complaintCode: "KN1", task: "resolve" },
      },
    ]);

    const salesWaiting = await getMyWork({ group: "waiting" });
    expect(salesWaiting.items.map((item) => item.key)).toEqual(["complaint-11", "complaint-12"]);
  });
});
