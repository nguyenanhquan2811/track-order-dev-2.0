import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { vietnamDateRange } from "@/shared/utils/timezone";
import { and, or, dashboardWorkPolicy, dashboardWorkSelect, WORK_STAGES, type WorkStage } from "./dashboardWorkPolicy";

const GROUPS = ["needs", "waiting", "done"] as const;
const SLA_GROUPS = ["overdue", "due-soon", "outside-window", "unavailable"] as const;
const PAGE_SIZE = 30;
const TWO_HOURS = 2 * 60 * 60 * 1000;
const input = z.object({
  group: z.enum(GROUPS).default("needs"), q: z.string().trim().max(64).optional(),
  stage: z.enum(WORK_STAGES).optional(), sla: z.enum(SLA_GROUPS).optional(),
  cursor: z.number().int().min(1).max(2_147_483_647).optional(),
}).strict();
export type DashboardWorkInput = z.input<typeof input>;
export type DashboardWorkGroup = typeof GROUPS[number];
export type DashboardSla = typeof SLA_GROUPS[number];
export type DashboardWorkStage = WorkStage;
const PRODUCTION_EVENTS = [
  "MARK_NO_STOCK", "CREATE_CUT_ORDER", "CONFIRM_SUPPLIER_ORDER", "START_PULLING",
  "CONFIRM_WAREHOUSE_RECEIPT", "START_CUTTING", "FINISH_CUTTING",
] as const;
export type DashboardEffect = typeof PRODUCTION_EVENTS[number] | "ASSIGNMENT" | "START" | "FINISH" | "PICKUP" | "PREPARE" | "PREPARED";
export type DashboardWorkItem = {
  key: string; orderId: number; orderCode: string; stage: WorkStage | null;
  caseId?: string; sla: DashboardSla; effect?: DashboardEffect; performedAt?: string;
};
export type DashboardWorkResult = {
  cursorReset?: boolean;
  counts: Record<DashboardWorkGroup, number>;
  slaCounts: Record<DashboardSla, number>;
  stageCounts: Partial<Record<WorkStage, number>>;
  matchedCount: number;
  items: DashboardWorkItem[];
  nextCursor: number | null;
};

function slaFilter(sla: DashboardSla, now: Date): Prisma.OrderWhereInput {
  const soon = new Date(now.getTime() + TWO_HOURS);
  if (sla === "overdue") return { slaDeadline: { lt: now } };
  if (sla === "due-soon") return { slaDeadline: { gte: now, lte: soon } };
  if (sla === "outside-window") return { slaDeadline: { gt: soon } };
  // The current schema requires a deadline for open orders. History does not
  // expose a deadline, nor should missing/nonvisible data imply not overdue.
  return or();
}

export function dashboardSlaGroup(deadline: Date | null, now: Date): DashboardSla {
  if (!deadline) return "unavailable";
  if (deadline < now) return "overdue";
  if (deadline.getTime() <= now.getTime() + TWO_HOURS) return "due-soon";
  return "outside-window";
}

async function readHistory(db: Prisma.TransactionClient, actorId: number, policy: ReturnType<typeof dashboardWorkPolicy>,
  search: Prisma.OrderWhereInput, now: Date, includeItems: boolean) {
  const { startInclusive, endExclusive } = vietnamDateRange(undefined, undefined, now);
  const createdAt = { gte: startInclusive, lt: endExclusive };
  const identity = { id: true, orderCode: true } as const;
  const status = db.orderStatusLog.fields;
  // One status log accompanies MARK_NO_STOCK, START_CUTTING and FINISH_CUTTING.
  // Those transitions are represented solely by their canonical production
  // event. Rows below include disjoint delivery/assignment effects instead.
  const deliveryTransitions: Prisma.OrderStatusLogWhereInput[] = [
    { fromStatus: "PREPARED", toStatus: "DELIVERING", order: { is: { orderDelivery: "DELIVERY" } } },
    { fromStatus: "DELIVERING", toStatus: "DELIVERED", order: { is: { orderDelivery: "DELIVERY" } } },
    { fromStatus: "PREPARED", toStatus: "DELIVERED", order: { is: { orderDelivery: "SELF_PICKUP" } } },
  ];
  // An active cutting case emits its own event for PREPARING → PREPARED.
  if (policy.personal) {
    const ordinary = { is: { productionCases: { none: { closedAt: null } } } };
    deliveryTransitions.push(
      { fromStatus: "CREATED", toStatus: "PREPARING", order: ordinary },
      { fromStatus: "PREPARING", toStatus: "PREPARED", order: ordinary },
    );
  }
  const productionWhere: Prisma.OrderProductionEventWhereInput = {
    actorId, createdAt, action: { in: [...PRODUCTION_EVENTS] }, toStage: { not: null },
    productionCase: { closedAt: null, cycle: { gt: 0 }, order: and(policy.historyProduction, search) },
  };
  const [production, productionCount, delivery] = await Promise.all([
    policy.canReadProduction && includeItems ? db.orderProductionEvent.findMany({
      where: productionWhere,
      select: { id: true, createdAt: true, action: true, productionCase: { select: { order: { select: identity } } } },
    }) : [],
    policy.canReadProduction && !includeItems ? db.orderProductionEvent.count({ where: productionWhere }) : 0,
    policy.canReadOrder ? db.orderStatusLog.findMany({
      where: { changedById: actorId, createdAt, AND: [
        { order: { is: and(policy.order, search) } },
        { OR: [
          { typeNotification: "UPDATE_ORDER_STATUS", OR: deliveryTransitions },
          { typeNotification: { in: ["UPDATE_DELIVERY_INFO", "UPDATE_DELIVERY_PERSON"] }, OR: [
            { oldDeliveryPersonId: null, newDeliveryPersonId: { not: null } },
            { oldDeliveryPersonId: { not: null }, newDeliveryPersonId: null },
            { NOT: { oldDeliveryPersonId: { equals: status.newDeliveryPersonId } } },
          ] },
        ] },
      ] },
      select: {
        id: true, createdAt: true, fromStatus: true, toStatus: true, typeNotification: true,
        order: { select: { ...identity, productionCases: { orderBy: { cycle: "desc" }, take: 1,
          select: { createdAt: true, closedAt: true } } } },
      },
    }) : [],
  ]);
  const currentDelivery = delivery.filter((log) => {
    if (!log.order) return false;
    const latest = log.order.productionCases[0];
    return !latest || log.createdAt >= (latest.closedAt ?? latest.createdAt);
  });
  if (!includeItems) return { count: productionCount + currentDelivery.length, items: [] };
  const entry = (key: string, row: { id: number; orderCode: string }, at: Date, effect: DashboardEffect): DashboardWorkItem => ({
    key, orderId: row.id, orderCode: row.orderCode, stage: null, sla: "unavailable", performedAt: at.toISOString(), effect,
  });
  const items = [
    ...production.map((event) => entry(`p-${event.id}`, event.productionCase.order, event.createdAt, event.action as DashboardEffect)),
    ...currentDelivery.flatMap((log) => log.order ? [entry(`o-${log.id}`, log.order, log.createdAt,
      log.typeNotification !== "UPDATE_ORDER_STATUS" ? "ASSIGNMENT" :
        log.toStatus === "PREPARING" ? "PREPARE" : log.toStatus === "PREPARED" ? "PREPARED" :
        log.toStatus === "DELIVERING" ? "START" : log.fromStatus === "PREPARED" ? "PICKUP" : "FINISH")] : []),
  ].sort((a, b) => (b.performedAt ?? "").localeCompare(a.performedAt ?? "") || a.key.localeCompare(b.key));
  return { count: items.length, items };
}

export async function getDashboardWork(value: DashboardWorkInput = {}): Promise<DashboardWorkResult> {
  const actor = await requireActor();
  const policy = dashboardWorkPolicy(actor);
  if (!policy.allowed) throw new AuthorizationError("Bạn không có quyền xem giám sát vận hành.", "UNAUTHORIZED", actor);
  const filters = input.parse(value);
  return prisma.$transaction((db) => readWork(db, actor.id, policy, filters), { isolationLevel: "RepeatableRead" });
}

export async function getMyWork(value: DashboardWorkInput = {}): Promise<DashboardWorkResult> {
  const actor = await requireActor();
  const policy = dashboardWorkPolicy(actor, "personal");
  if (!policy.allowed) throw new AuthorizationError("Bạn không có quyền xem công việc.", "UNAUTHORIZED", actor);
  const filters = input.parse(value);
  return prisma.$transaction(async (db) => {
    const result = await readWork(db, actor.id, policy, filters);
    if (filters.cursor && (result.cursorReset || !result.items.length)) {
      return { ...await readWork(db, actor.id, policy, { ...filters, cursor: undefined }), cursorReset: true };
    }
    return result;
  }, { isolationLevel: "RepeatableRead" });
}

async function readWork(db: Prisma.TransactionClient, actorId: number, policy: ReturnType<typeof dashboardWorkPolicy>,
  { group, stage, sla, cursor, q }: z.output<typeof input>): Promise<DashboardWorkResult> {
  const now = new Date();
  // Prisma ILIKE uses %, _ and backslash as pattern syntax: escape them for
  // literal substring search, including when this adapter is invoked directly.
  const search: Prisma.OrderWhereInput = q ? { orderCode: { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } } : {};
  const needs = and(policy.needs, search);
  const waiting = and(policy.awaiting, search);
  const staged = and(group === "waiting" ? policy.awaitingWhere(stage) : policy.workWhere(stage), search);
  const bySla = (key: DashboardSla) => policy.hideSla ? (key === "unavailable" ? {} : or()) : slaFilter(key, now);
  const matching = sla ? and(staged, bySla(sla)) : staged;
  const historyPromise = readHistory(db, actorId, policy, search, now, group === "done");
  const countsPromise = Promise.all([db.order.count({ where: needs }), db.order.count({ where: waiting })]);
  const slaPromise = group === "done" ? Promise.resolve([0, 0, 0, 0]) : Promise.all(SLA_GROUPS.map((key) =>
    (policy.hideSla ? key !== "unavailable" : key === "unavailable") ? Promise.resolve(0) : db.order.count({ where: and(staged, bySla(key)) })));
  const matchedPromise = group === "done" ? Promise.resolve(0) : db.order.count({ where: matching });
  const stagePromise = group === "done" ? Promise.resolve([]) : Promise.all((group === "waiting"
    ? policy.waitingStages : policy.workStages).map(async (key) => [key, await db.order.count({ where: and(
      group === "waiting" ? policy.awaitingWhere(key) : policy.workWhere(key), search, ...(sla ? [bySla(sla)] : []),
    ) })] as const));
  let cursorReset = false;
  const itemsPromise = group === "done" ? Promise.resolve([]) : (async () => {
    // A supplied cursor must belong to this exact current scope and filter.
    // Explicit keyset avoids using another actor's row as an SLA oracle.
    const after = cursor ? await db.order.findFirst({ where: and(matching, { id: cursor }), select: { id: true, slaDeadline: true } }) : null;
    cursorReset = !!cursor && !after;
    if (policy.hideSla) return db.order.findMany({
      where: after ? and(matching, { id: { gt: after.id } }) : matching,
      orderBy: { id: "asc" }, take: PAGE_SIZE + 1, select: dashboardWorkSelect,
    });
    return db.order.findMany({
      where: after ? and(matching, or({ slaDeadline: { gt: after.slaDeadline } }, { slaDeadline: after.slaDeadline, id: { gt: after.id } })) : matching,
      orderBy: [{ slaDeadline: "asc" }, { id: "asc" }], take: PAGE_SIZE + 1, select: dashboardWorkSelect,
    });
  })();
  const [[needCount, waitingCount], history, slas, matched, rows, stages] = await Promise.all([
    countsPromise, historyPromise, slaPromise, matchedPromise, itemsPromise, stagePromise,
  ]);
  const counts = { needs: needCount, waiting: waitingCount, done: history.count };
  const slaCounts = { overdue: slas[0], "due-soon": slas[1], "outside-window": slas[2], unavailable: slas[3] };
  const stageCounts = Object.fromEntries(stages);
  if (group === "done") {
    const offset = cursor && cursor < history.count ? cursor : 0;
    return { counts, slaCounts, stageCounts, matchedCount: history.count, ...(cursor && !offset ? { cursorReset: true } : {}), items: history.items.slice(offset, offset + PAGE_SIZE),
      nextCursor: offset + PAGE_SIZE < history.count ? offset + PAGE_SIZE : null };
  }
  const page = rows.slice(0, PAGE_SIZE);
  const items = page.flatMap((row): DashboardWorkItem[] => {
    const current = group === "needs" ? policy.workStage(row) : policy.waitingStage(row);
    // SQL uses the same predicates and the validated active-case identity/unique
    // indexes. Fail closed if persisted data nevertheless violates the model.
    if (!current || !policy.isValid(row) || (stage && current !== stage)) return [];
    const candidate = group === "needs" && ["AWAITING_CUT_ORDER", "CUT_ORDER_CREATED", "SUPPLIER_ORDERED", "PULLING", "WAREHOUSE_RECEIVED", "CUTTING"].includes(current)
      ? row.productionCases[0]?.id : undefined;
    return [{ key: `order-${row.id}`, orderId: row.id, orderCode: row.orderCode, stage: current,
      ...(candidate && !policy.personal ? { caseId: candidate } : {}), sla: policy.hideSla ? "unavailable" : dashboardSlaGroup(row.slaDeadline, now) }];
  });
  return { counts, slaCounts, stageCounts, matchedCount: matched, items, ...(cursorReset ? { cursorReset } : {}), nextCursor: rows.length > PAGE_SIZE ? page.at(-1)?.id ?? null : null };
}
