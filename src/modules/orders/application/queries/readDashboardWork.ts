import "server-only";

import type { OrderComplaintStatus, OrderDelivery, OrderStatus, OrderType, Prisma, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { AuthorizationError, requireActor, type Actor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A, type ProductionRecordContext, type ProductionStage, type ProductionTrack } from "@/lib/authorization/business-actions";
import { vietnamDateRange } from "@/shared/utils/timezone";
import { and, or, dashboardWorkPolicy, dashboardWorkSelect, WORK_STAGES, type WorkStage } from "./dashboardWorkPolicy";

const GROUPS = ["needs", "waiting", "done"] as const;
const SLA_GROUPS = ["overdue", "due-soon", "outside-window", "unavailable"] as const;
const PAGE_SIZE = 30;
const TWO_HOURS = 2 * 60 * 60 * 1000;
const input = z.object({
  group: z.enum(GROUPS).default("needs"), q: z.string().trim().max(64).optional(),
  stage: z.enum(WORK_STAGES).optional(), sla: z.enum(SLA_GROUPS).optional(),
  sort: z.enum(["newest", "oldest"]).optional(),
  cursor: z.number().int().min(1).max(2_147_483_647).optional(),
}).strict();
export type DashboardWorkInput = z.input<typeof input>;
export type DashboardWorkGroup = typeof GROUPS[number];
export type DashboardSla = typeof SLA_GROUPS[number];
export type DashboardWorkStage = WorkStage;
type ProductionDashboardEffect =
  | "MARK_NO_STOCK" | "CREATE_CUT_ORDER" | "START_CUTTING" | "FINISH_CUTTING"
  | "START_PULLING" | "CONFIRM_WAREHOUSE_RECEIPT" | "SWITCH_TRACK";
export type DashboardEffect = ProductionDashboardEffect | "ASSIGNMENT" | "START" | "FINISH" | "PICKUP" | "PREPARE" | "PREPARED";
export type DashboardWorkItem = {
  key: string; orderId: number; orderCode: string; stage: WorkStage | null;
  caseId?: string; sla: DashboardSla; effect?: DashboardEffect; performedAt?: string;
  multipleActions?: boolean;
  complaintBadge?: { code: string; resolution: "COMPENSATE" | "EXCHANGE" };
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

export type IdentityLine =
  | { kind: "customer"; value: string }
  | { kind: "address"; value: string }
  | { kind: "cutOrder"; value: string }
  | { kind: "cycle"; value: string }
  | { kind: "originalDeadline"; value: string }
  | { kind: "requestedSla"; value: string }
  | { kind: "orderInfo"; value: string }
  | { kind: "dispatchNote"; value: string };

export type MyWorkTask = "check_stock" | "prepare" | "cut" | "start_cutting" | "finish_cutting" | "pulling" | "stock"
  | "dispatch" | "start" | "finish" | "pickup";
type MyWorkIdentity = { primary: IdentityLine | null; secondary: IdentityLine | null };
type MyWorkItemBase = {
  key: string;
  orderId: number;
  orderCode: string;
  identity: MyWorkIdentity;
  complaintBadge?: { code: string; resolution: "COMPENSATE" | "EXCHANGE" };
};
export type MyWorkItem =
  | (MyWorkItemBase & { group: "needs"; stage: WorkStage; responsibility: "personal" | "department"; sla: DashboardSla; targetTask: MyWorkTask | null; openDetail?: boolean })
  | (MyWorkItemBase & { group: "waiting"; stage: WorkStage; sla: DashboardSla })
  | (MyWorkItemBase & { group: "done"; effect: DashboardEffect; performedAt: string });
export type MyWorkResult = {
  counts: Record<"needs" | "waiting" | "done", number>;
  needsSla: { overdue: number; dueSoon: number } | null;
  stageCounts: Partial<Record<WorkStage, number>>;
  matchedCount: number;
  items: MyWorkItem[];
  nextCursor: number | null;
  cursorReset?: boolean;
  pendingComplaintCount?: number;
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

type ProductionCaseIdentity = {
  cycle: number; cutOrderText: string | null; requestedSlaText?: string | null;
};
const PRODUCTION_LOG_TRANSITIONS = [
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "CREATED", toStatus: "NO_STOCK" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "NO_STOCK", toStatus: "CUT_ORDER_CREATED" },
  { typeNotification: "CREATE_ORDER", fromStatus: null, toStatus: "CUT_ORDER_CREATED" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "CUT_ORDER_CREATED", toStatus: "CUTTING" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "CUTTING", toStatus: "STOCK_READY" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "CUT_ORDER_CREATED", toStatus: "PULLING" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "PULLING", toStatus: "STOCK_READY" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "CUT_ORDER_CREATED", toStatus: "CUT_ORDER_CREATED" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "CUTTING", toStatus: "PULLING" },
  { typeNotification: "UPDATE_ORDER_STATUS", fromStatus: "PULLING", toStatus: "CUTTING" },
] as const satisfies readonly Prisma.OrderStatusLogWhereInput[];

function productionEffectForLog(log: {
  typeNotification: TypeNotification | null;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
}): DashboardEffect | null {
  if (log.typeNotification === "CREATE_ORDER") {
    return log.fromStatus === null && log.toStatus === "CUT_ORDER_CREATED" ? "CREATE_CUT_ORDER" : null;
  }
  if (log.typeNotification !== "UPDATE_ORDER_STATUS") return null;
  if (log.fromStatus === "CREATED" && log.toStatus === "NO_STOCK") return "MARK_NO_STOCK";
  if (log.fromStatus === "NO_STOCK" && log.toStatus === "CUT_ORDER_CREATED") return "CREATE_CUT_ORDER";
  if (log.fromStatus === "CUT_ORDER_CREATED" && log.toStatus === "CUTTING") return "START_CUTTING";
  if (log.fromStatus === "CUTTING" && log.toStatus === "STOCK_READY") return "FINISH_CUTTING";
  if (log.fromStatus === "CUT_ORDER_CREATED" && log.toStatus === "PULLING") return "START_PULLING";
  if (log.fromStatus === "PULLING" && log.toStatus === "STOCK_READY") return "CONFIRM_WAREHOUSE_RECEIPT";
  if (
    (log.fromStatus === "CUT_ORDER_CREATED" && log.toStatus === "CUT_ORDER_CREATED") ||
    (log.fromStatus === "CUTTING" && log.toStatus === "PULLING") ||
    (log.fromStatus === "PULLING" && log.toStatus === "CUTTING")
  ) {
    return "SWITCH_TRACK";
  }
  return null;
}

async function readHistory(db: Prisma.TransactionClient, actorId: number, policy: ReturnType<typeof dashboardWorkPolicy>,
  search: Prisma.OrderWhereInput, now: Date, includeItems: boolean) {
  const { startInclusive, endExclusive } = vietnamDateRange(undefined, undefined, now);
  const createdAt = { gte: startInclusive, lt: endExclusive };
  const identity = { id: true, orderCode: true } as const;
  const status = db.orderStatusLog.fields;
  const includeCaseIdentity = includeItems && policy.personal;
  const deliveryTransitions: Prisma.OrderStatusLogWhereInput[] = [
    { fromStatus: "PREPARED", toStatus: "DELIVERING", order: { is: { orderDelivery: "DELIVERY" } } },
    { fromStatus: "DELIVERING", toStatus: "DELIVERED", order: { is: { orderDelivery: "DELIVERY" } } },
    { fromStatus: "PREPARED", toStatus: "DELIVERED", order: { is: { orderDelivery: "SELF_PICKUP" } } },
  ];
  if (policy.personal) {
    const ordinary = { is: { productionCases: { none: { closedAt: null } } } };
    deliveryTransitions.push(
      { fromStatus: "CREATED", toStatus: "PREPARING", order: ordinary },
      { fromStatus: "STOCK_READY", toStatus: "PREPARING", order: ordinary },
      { fromStatus: "PREPARING", toStatus: "PREPARED", order: ordinary },
    );
  }
  const [production, delivery] = await Promise.all([
    policy.canReadProduction ? db.orderStatusLog.findMany({
      where: {
        changedById: actorId,
        createdAt,
        order: { is: and(policy.historyProduction, search) },
        OR: [...PRODUCTION_LOG_TRANSITIONS],
      },
      select: {
        id: true, createdAt: true, fromStatus: true, toStatus: true, typeNotification: true,
        order: {
          select: {
            ...identity,
            productionCases: {
              orderBy: { cycle: "desc" },
              take: 1,
              select: {
                cycle: true,
                createdAt: true,
                ...(includeCaseIdentity ? {
                  cutOrderText: true,
                  requestedSlaText: true,
                } : {}),
              },
            },
          },
        },
      },
    }) : Promise.resolve([]),
    policy.canReadOrder ? db.orderStatusLog.findMany({
      where: { changedById: actorId, createdAt, AND: [
        { order: { is: and(policy.historyOrder, search) } },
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
    }) : Promise.resolve([]),
  ]);
  // Keep logs from the latest cycle (including when that cycle is closed after
  // moving to PREPARING/DELIVERED), while still skipping superseded older cycles.
  const currentProduction = production.flatMap((log) => {
    const effect = productionEffectForLog(log);
    if (!effect || !log.order) return [];
    const latest = log.order.productionCases[0];
    if (latest && log.createdAt < latest.createdAt) return [];
    return [{ log, effect, order: log.order, latest }];
  });
  const currentDelivery = delivery.filter((log) => {
    if (!log.order) return false;
    const latest = log.order.productionCases[0];
    return !latest || log.createdAt >= (latest.closedAt ?? latest.createdAt);
  });
  const caseIdentities = new Map<string, ProductionCaseIdentity>();
  if (!includeItems) {
    const count = policy.personal
      ? new Set([
          ...currentProduction.map(({ order }) => order.id),
          ...currentDelivery.flatMap((log) => log.order ? [log.order.id] : []),
        ]).size
      : currentProduction.length + currentDelivery.length;
    return { count, items: [], caseIdentities };
  }
  if (includeCaseIdentity) {
    for (const { log, latest } of currentProduction) {
      if (!latest) continue;
      caseIdentities.set(`p-${log.id}`, {
        cycle: latest.cycle,
        cutOrderText: latest.cutOrderText ?? null,
        requestedSlaText: latest.requestedSlaText ?? null,
      });
    }
  }
  const entry = (key: string, row: { id: number; orderCode: string }, at: Date, effect: DashboardEffect): DashboardWorkItem => ({
    key, orderId: row.id, orderCode: row.orderCode, stage: null, sla: "unavailable", performedAt: at.toISOString(), effect,
  });
  const items = [
    ...currentProduction.map(({ log, effect, order }) => entry(`p-${log.id}`, order, log.createdAt, effect)),
    ...currentDelivery.flatMap((log) => log.order ? [entry(`o-${log.id}`, log.order, log.createdAt,
      log.typeNotification !== "UPDATE_ORDER_STATUS" ? "ASSIGNMENT" :
        log.toStatus === "PREPARING" ? "PREPARE" : log.toStatus === "PREPARED" ? "PREPARED" :
        log.toStatus === "DELIVERING" ? "START" : log.fromStatus === "PREPARED" ? "PICKUP" : "FINISH")] : []),
  ].sort((a, b) => (b.performedAt ?? "").localeCompare(a.performedAt ?? "") || a.key.localeCompare(b.key));
  if (!policy.personal) return { count: items.length, items, caseIdentities };

  // Keep the newest effect per order across both history sources before pagination.
  const latestByOrder = new Map<number, DashboardWorkItem>();
  for (const item of items) {
    if (!latestByOrder.has(item.orderId)) latestByOrder.set(item.orderId, item);
  }
  return { count: latestByOrder.size, items: [...latestByOrder.values()], caseIdentities };
}

export async function getDashboardWork(value: DashboardWorkInput = {}): Promise<DashboardWorkResult> {
  const actor = await requireActor();
  const policy = dashboardWorkPolicy(actor);
  if (!policy.allowed) throw new AuthorizationError("Bạn không có quyền xem giám sát vận hành.", "UNAUTHORIZED", actor);
  const filters = input.parse(value);
  return prisma.$transaction(async (db) => {
    const { caseIdentities: _caseIdentities, ...result } = await readWork(db, actor.id, policy, filters);
    void _caseIdentities;
    return result;
  }, { isolationLevel: "RepeatableRead" });
}

export async function getMyWork(value: DashboardWorkInput = {}): Promise<MyWorkResult> {
  const actor = await requireActor();
  const policy = dashboardWorkPolicy(actor, "personal");
  if (!policy.allowed) throw new AuthorizationError("Bạn không có quyền xem công việc.", "UNAUTHORIZED", actor);
  const filters = input.parse({ ...value, sort: value.sort ?? "newest" });
  return prisma.$transaction(async (db): Promise<MyWorkResult> => {
    const now = new Date();
    let result = await readWork(db, actor.id, policy, filters, now);
    if (filters.cursor && (result.cursorReset || !result.items.length)) {
      result = { ...await readWork(db, actor.id, policy, { ...filters, cursor: undefined }, now), cursorReset: true };
    }
    const countsPromise = filters.q
      ? Promise.all([
          db.order.count({ where: policy.needs }),
          db.order.count({ where: policy.awaiting }),
          readHistory(db, actor.id, policy, {}, now, false).then((history) => history.count),
        ])
      : Promise.resolve([result.counts.needs, result.counts.waiting, result.counts.done] as const);
    const [[needs, waiting, done], identity, pendingComplaintCount] = await Promise.all([
      countsPromise,
      projectMyWorkIdentity(db, actor, policy, result.items, result.caseIdentities),
      countActorPendingComplaints(db, actor),
    ]);
    const needsSla = policy.hideSla ? null
      : filters.group === "needs" && !filters.stage && !filters.q
        ? { overdue: result.slaCounts.overdue, dueSoon: result.slaCounts["due-soon"] }
        : {
            overdue: await db.order.count({ where: and(policy.workWhere(), slaFilter("overdue", now)) }),
            dueSoon: await db.order.count({ where: and(policy.workWhere(), slaFilter("due-soon", now)) }),
          };
    const items: MyWorkItem[] = result.items.flatMap((item): MyWorkItem[] => {
      const shared = {
        key: item.key,
        orderId: item.orderId,
        orderCode: item.orderCode,
        identity: identity.get(item.key) ?? { primary: null, secondary: null },
        ...(item.complaintBadge ? { complaintBadge: item.complaintBadge } : {}),
      };
      if (filters.group === "done") {
        return item.effect && item.performedAt
          ? [{ ...shared, group: "done", effect: item.effect, performedAt: item.performedAt }]
          : [];
      }
      if (!item.stage) return [];
      if (filters.group === "waiting") return [{ ...shared, group: "waiting", stage: item.stage, sla: item.sla }];
      const multipleActions = Boolean(item.multipleActions);
      return [{
        ...shared,
        group: "needs",
        stage: item.stage,
        responsibility: isDepartmentWork(item.stage) ? "department" : "personal",
        sla: item.sla,
        targetTask: multipleActions ? null : taskForStage(item.stage),
        ...(multipleActions ? { openDetail: true } : {}),
      }];
    });
    return {
      counts: { needs, waiting, done },
      needsSla,
      stageCounts: result.stageCounts,
      matchedCount: result.matchedCount,
      items,
      nextCursor: result.nextCursor,
      ...(result.cursorReset ? { cursorReset: true } : {}),
      ...(pendingComplaintCount > 0 ? { pendingComplaintCount } : {}),
    };
  }, { isolationLevel: "RepeatableRead" });
}

async function countActorPendingComplaints(db: Prisma.TransactionClient, actor: Actor): Promise<number> {
  if (
    !actor.isActive ||
    typeof (db as { orderComplaint?: { count?: unknown } }).orderComplaint?.count !== "function" ||
    !authorizeBusinessAction(actor, A.COMPLAINT.LIST_VIEW, undefined).allowed
  ) {
    return 0;
  }
  const canReview = authorizeBusinessAction(actor, A.COMPLAINT.REVIEW, undefined).allowed;
  const canClose = authorizeBusinessAction(actor, A.COMPLAINT.CLOSE, {
    createdById: actor.id,
    deliveryPersonId: null,
  }).allowed;
  const orClauses: Prisma.OrderComplaintWhereInput[] = [];
  if (canReview) {
    orClauses.push({ status: { in: ["CREATED" as OrderComplaintStatus, "INVESTIGATING" as OrderComplaintStatus] } });
  }
  if (canClose) {
    orClauses.push({ status: "INFORMED" as OrderComplaintStatus, order: { createdById: actor.id } });
  }
  if (orClauses.length === 0) return 0;
  return db.orderComplaint.count({ where: { OR: orClauses } });
}

const identityAuthorizationSelect = {
  id: true,
  createdById: true,
  deliveryPersonId: true,
  orderStatus: true,
  productionCases: {
    where: { closedAt: null }, take: 1,
    select: { id: true, orderId: true, cycle: true, stage: true, nextTrack: true, closedAt: true },
  },
} satisfies Prisma.OrderSelect;
type IdentityAuthorizationRow = Prisma.OrderGetPayload<{ select: typeof identityAuthorizationSelect }>;
type OrderIdentityProjection = {
  id: number; customerName?: string; orderType?: OrderType; orderDelivery?: OrderDelivery;
  deliveryAddress?: string | null; slaDeadline?: Date; dispatchNote?: string | null;
};
type ProductionIdentityProjection = {
  id: number;
  productionCases: Array<{
    cycle: number; cutOrderText: string | null; requestedSlaText?: string | null;
  }>;
};
const ORDER_TYPE_TEXT: Record<OrderType, string> = {
  URGENT: "Gấp · 2 giờ", NORMAL4: "Khổ chuẩn · 4 giờ", NORMAL6: "Khổ chuẩn · 8 giờ", NORMAL8: "Khổ cắt · 3 ngày",
};
const ORDER_DELIVERY_TEXT: Record<OrderDelivery, string> = { SELF_PICKUP: "Khách lấy", DELIVERY: "Vận chuyển" };
const line = <K extends IdentityLine["kind"]>(kind: K, value: string | null | undefined): Extract<IdentityLine, { kind: K }> | null => {
  const text = value?.trim();
  return text ? { kind, value: text } as Extract<IdentityLine, { kind: K }> : null;
};

function taskForStage(stage: WorkStage): MyWorkTask | null {
  const tasks: Partial<Record<WorkStage, MyWorkTask>> = {
    CREATED: "check_stock",
    STOCK_READY: "prepare",
    PREPARING: "prepare",
    AWAITING_CUT_ORDER: "cut",
    CUT_ORDER_CUTTING: "start_cutting",
    CUT_ORDER_PULLING: "pulling",
    CUTTING: "finish_cutting",
    PULLING: "stock",
    DISPATCH: "dispatch",
    START: "start",
    FINISH: "finish",
    PICKUP: "pickup",
  };
  return tasks[stage] ?? null;
}
const isDepartmentWork = (stage: WorkStage) =>
  stage === "CUT_ORDER_CUTTING" || stage === "CUT_ORDER_PULLING" ||
  stage === "CUTTING" || stage === "PULLING" || stage === "STOCK_READY";

function identityFor(stage: WorkStage | null, order: OrderIdentityProjection | undefined,
  production: ProductionIdentityProjection | undefined): MyWorkIdentity {
  const active = production?.productionCases[0];
  const customer = line("customer", order?.customerName);
  const address = line("address", order?.deliveryAddress);
  const cutOrder = line("cutOrder", active?.cutOrderText);
  const requestedSla = line("requestedSla", active?.requestedSlaText);
  const cycle = active ? line("cycle", String(active.cycle)) : null;
  const deadline = order?.slaDeadline ? line("originalDeadline", order.slaDeadline.toISOString()) : null;
  const orderInfo = order?.orderType
    ? line("orderInfo", `${ORDER_TYPE_TEXT[order.orderType]}${order.orderDelivery ? ` · ${ORDER_DELIVERY_TEXT[order.orderDelivery]}` : ""}`)
    : null;
  const dispatchNote = line("dispatchNote", order?.dispatchNote);
  switch (stage) {
    case "CREATED": return { primary: customer, secondary: orderInfo ?? dispatchNote };
    case "PREPARING": return { primary: customer, secondary: dispatchNote };
    case "AWAITING_CUT_ORDER": return { primary: customer, secondary: deadline };
    case "CUT_ORDER_CUTTING":
    case "CUT_ORDER_PULLING": return { primary: cutOrder, secondary: requestedSla };
    case "CUTTING":
    case "PULLING": return { primary: cutOrder, secondary: requestedSla ?? cycle };
    case "STOCK_READY": return { primary: cutOrder ?? customer, secondary: customer };
    case "DISPATCH": case "START": return { primary: address, secondary: customer };
    case "FINISH": return { primary: customer, secondary: address };
    case "PICKUP": return { primary: customer, secondary: dispatchNote };
    default: return { primary: null, secondary: null };
  }
}

function effectStage(effect: DashboardEffect): WorkStage | null {
  switch (effect) {
    case "MARK_NO_STOCK": return "CREATED";
    case "CREATE_CUT_ORDER": return "AWAITING_CUT_ORDER";
    case "START_CUTTING": return "CUT_ORDER_CUTTING";
    case "FINISH_CUTTING": return "CUTTING";
    case "START_PULLING": return "CUT_ORDER_PULLING";
    case "CONFIRM_WAREHOUSE_RECEIPT": return "PULLING";
    case "SWITCH_TRACK": return "CUT_ORDER_CUTTING";
    case "ASSIGNMENT": return "DISPATCH";
    case "PREPARE": case "PREPARED": return "PREPARING";
    case "START": return "START";
    case "FINISH": return "FINISH";
    case "PICKUP": return "PICKUP";
  }
}

async function projectMyWorkIdentity(db: Prisma.TransactionClient, actor: Actor,
  policy: ReturnType<typeof dashboardWorkPolicy>, items: DashboardWorkItem[],
  caseIdentities?: Map<string, ProductionCaseIdentity>) {
  const ids = [...new Set(items.map(({ orderId }) => orderId))];
  if (!ids.length) return new Map<string, MyWorkIdentity>();

  const authorizationRows = await db.order.findMany({
    where: and(or(policy.historyOrder, policy.historyProduction), { id: { in: ids } }),
    select: identityAuthorizationSelect,
  });
  const orderIds: number[] = [];
  const productionIds: number[] = [];
  for (const row of authorizationRows as IdentityAuthorizationRow[]) {
    if (policy.canReadOrder && authorizeBusinessAction(actor, A.ORDER.DETAIL_VIEW, row).allowed) orderIds.push(row.id);
    const active = row.productionCases[0];
    const record: ProductionRecordContext = {
      orderId: row.id,
      createdById: row.createdById,
      deliveryPersonId: row.deliveryPersonId,
      orderStatus: row.orderStatus,
      activeCase: active
        ? {
            ...active,
            closedAt: null,
            stage: active.stage as ProductionStage,
            nextTrack: (active.nextTrack as ProductionTrack | null) ?? null,
          }
        : null,
    };
    if (policy.canReadProduction && authorizeBusinessAction(actor, A.PRODUCTION.VIEW_DETAIL, { kind: "record", record }).allowed) productionIds.push(row.id);
  }

  const canReadDeliveryInfo = authorizeBusinessAction(actor, A.ORDER.FIELD_DELIVERY_INFO_VIEW, undefined).allowed;
  const canReadDispatchNote = authorizeBusinessAction(actor, A.ORDER.FIELD_DISPATCH_NOTE_VIEW, undefined).allowed;
  const [orderRows, productionRows] = await Promise.all([
    orderIds.length ? db.order.findMany({
      where: and(policy.historyOrder, { id: { in: orderIds } }),
      select: {
        id: true, customerName: true, orderType: true,
        orderDelivery: canReadDeliveryInfo, deliveryAddress: canReadDeliveryInfo,
        slaDeadline: !policy.hideSla, dispatchNote: canReadDispatchNote,
      },
    }) as unknown as Promise<OrderIdentityProjection[]> : Promise.resolve([]),
    productionIds.length ? db.order.findMany({
      where: and(policy.historyProduction, { id: { in: productionIds } }),
      select: {
        id: true,
        productionCases: {
          where: { closedAt: null }, take: 1,
          select: {
            cycle: true, cutOrderText: true, requestedSlaText: true,
          },
        },
      },
    }) as unknown as Promise<ProductionIdentityProjection[]> : Promise.resolve([]),
  ]);
  const orderById = new Map(orderRows.map((row) => [row.id, row]));
  const productionById = new Map(productionRows.map((row) => [row.id, row]));
  return new Map(items.map((item) => {
    const stage = item.stage ?? (item.effect ? effectStage(item.effect) : null);
    const closedCase = caseIdentities?.get(item.key);
    const production = productionById.get(item.orderId)
      ?? (closedCase ? { id: item.orderId, productionCases: [closedCase] } : undefined);
    return [item.key, identityFor(stage, orderById.get(item.orderId), production)] as const;
  }));
}

async function readWork(db: Prisma.TransactionClient, actorId: number, policy: ReturnType<typeof dashboardWorkPolicy>,
  { group, stage, sla, cursor, q, sort }: z.output<typeof input>, now = new Date()): Promise<DashboardWorkResult & { caseIdentities: Map<string, ProductionCaseIdentity> }> {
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
  const matchedPromise = group === "done" ? Promise.resolve(0) : stage || sla
    ? db.order.count({ where: matching })
    : countsPromise.then(([needCount, waitingCount]) => group === "waiting" ? waitingCount : needCount);
  const stagePromise = group === "done" ? Promise.resolve([]) : Promise.all((group === "waiting"
    ? policy.waitingStages : policy.workStages).map(async (key) => [key, await db.order.count({ where: and(
      group === "waiting" ? policy.awaitingWhere(key) : policy.workWhere(key), search, ...(sla ? [bySla(sla)] : []),
    ) })] as const));
  let cursorReset = false;
  const itemsPromise = group === "done" ? Promise.resolve([]) : (async () => {
    // A supplied cursor must belong to this exact current scope and filter.
    // Explicit keyset avoids using another actor's row as an SLA oracle.
    const after = cursor ? await db.order.findFirst({ where: and(matching, { id: cursor }),
      select: sort ? { id: true, createdAt: true } : policy.hideSla ? { id: true } : { id: true, slaDeadline: true } }) : null;
    cursorReset = !!cursor && !after;
    const select = {
      ...dashboardWorkSelect,
      ...(policy.hideSla ? { slaDeadline: false } : {}),
      ...(!policy.selectDeliveryFields ? { deliveryAddress: false, vehicleInfo: false } : {}),
    };
    if (sort) {
      const direction = sort === "oldest" ? "asc" : "desc";
      const comparison = sort === "oldest" ? "gt" : "lt";
      const createdAt = (after as { createdAt: Date } | null)?.createdAt;
      return db.order.findMany({
        where: after ? and(matching, or({ createdAt: { [comparison]: createdAt } }, { createdAt, id: { [comparison]: after.id } })) : matching,
        orderBy: [{ createdAt: direction }, { id: direction }], take: PAGE_SIZE + 1, select,
      });
    }
    if (policy.hideSla) return db.order.findMany({
      where: after ? and(matching, { id: { gt: after.id } }) : matching,
      orderBy: { id: "asc" }, take: PAGE_SIZE + 1, select,
    });
    const deadline = after ? (after as { id: number; slaDeadline: Date }).slaDeadline : undefined;
    return db.order.findMany({
      where: after ? and(matching, or({ slaDeadline: { gt: deadline } }, { slaDeadline: deadline, id: { gt: after.id } })) : matching,
      orderBy: [{ slaDeadline: "asc" }, { id: "asc" }], take: PAGE_SIZE + 1, select,
    });
  })();
  const [[needCount, waitingCount], history, slas, matched, rows, stages] = await Promise.all([
    countsPromise, historyPromise, slaPromise, matchedPromise, itemsPromise, stagePromise,
  ]);
  const counts = { needs: needCount, waiting: waitingCount, done: history.count };
  const slaCounts = { overdue: slas[0], "due-soon": slas[1], "outside-window": slas[2], unavailable: slas[3] };
  const stageCounts = Object.fromEntries(stages);
  if (group === "done") {
    const items = sort === "oldest" ? history.items.reverse() : history.items;
    const offset = cursor && cursor < history.count ? cursor : 0;
    return { counts, slaCounts, stageCounts, matchedCount: history.count, ...(cursor && !offset ? { cursorReset: true } : {}), items: items.slice(offset, offset + PAGE_SIZE),
      nextCursor: offset + PAGE_SIZE < history.count ? offset + PAGE_SIZE : null, caseIdentities: history.caseIdentities };
  }
  const page = rows.slice(0, PAGE_SIZE);
  const items = page.flatMap((row): DashboardWorkItem[] => {
    const current = group === "needs" ? policy.workStage(row) : policy.waitingStage(row);
    // SQL uses the same predicates and the validated active-case identity/unique
    // indexes. Fail closed if persisted data nevertheless violates the model.
    if (!current || !policy.isValid(row) || (stage && current !== stage)) return [];
    const candidate = group === "needs" && ["AWAITING_CUT_ORDER", "CUT_ORDER_CUTTING", "CUT_ORDER_PULLING", "CUTTING", "PULLING"].includes(current)
      ? row.productionCases[0]?.id : undefined;
    const multipleActions = group === "needs" && policy.personal && policy.hasMultipleWorkActions(row);
    const rawComplaint = "sourceComplaint" in row
      ? (row as { sourceComplaint?: { code: string; resolution: string | null } | null }).sourceComplaint
      : null;
    const complaintBadge = rawComplaint && (rawComplaint.resolution === "COMPENSATE" || rawComplaint.resolution === "EXCHANGE")
      ? { code: rawComplaint.code, resolution: rawComplaint.resolution as "COMPENSATE" | "EXCHANGE" }
      : undefined;
    return [{ key: `order-${row.id}`, orderId: row.id, orderCode: row.orderCode, stage: current,
      ...(candidate && !policy.personal ? { caseId: candidate } : {}),
      ...(multipleActions ? { multipleActions: true } : {}),
      ...(complaintBadge ? { complaintBadge } : {}),
      sla: policy.hideSla ? "unavailable" : dashboardSlaGroup(row.slaDeadline, now) }];
  });
  return { counts, slaCounts, stageCounts, matchedCount: matched, items, ...(cursorReset ? { cursorReset } : {}), nextCursor: rows.length > PAGE_SIZE ? page.at(-1)?.id ?? null : null, caseIdentities: history.caseIdentities };
}
