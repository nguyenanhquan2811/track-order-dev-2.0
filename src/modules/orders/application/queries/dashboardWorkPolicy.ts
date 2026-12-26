import "server-only";

import type { OrderStatus, Prisma } from "@prisma/client";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import {
  BUSINESS_ACTIONS as A,
  type BusinessAction,
  type ProductionOrderStatus,
  type ProductionStage,
  type ProductionTrack,
} from "@/lib/authorization/business-actions";
import type { ResolvedScope } from "@/lib/authorization/decision";
import { compileOrderScopeWhere } from "@/lib/authorization/scopes/order-scope.server";
import { compileProductionScopeWhere, isValidProductionRecord } from "@/lib/authorization/scopes/production-scope.server";
import type { Actor } from "@/modules/authz/domain/actor";
import { getMissingPreparedRequirements } from "@/modules/orders/domain/preparedRequirements";
import {
  forwardAncestors,
  matchesPersonalFlowNode,
  personalFlowNodeWhere,
  type PersonalFlowNode,
} from "./personalWaitingGraph";

export const WORK_STAGES = [
  "CREATED",
  "AWAITING_CUT_ORDER",
  "CUT_ORDER_CUTTING",
  "CUT_ORDER_PULLING",
  "CUTTING",
  "PULLING",
  "STOCK_READY",
  "PREPARING",
  "DISPATCH",
  "START",
  "FINISH",
  "PICKUP",
  "COORDINATION",
  "COMPLAINT_CREATED",
  "COMPLAINT_INVESTIGATING",
  "COMPLAINT_INFORMED",
] as const;
export type WorkStage = typeof WORK_STAGES[number];

type ProductionWorkKey = "AWAITING_CUT_ORDER" | "CUT_ORDER_CUTTING" | "CUT_ORDER_PULLING" | "CUTTING" | "PULLING";

const PRODUCTION_WORK: Record<ProductionWorkKey, {
  stage: ProductionStage;
  status: ProductionOrderStatus;
  nextTrack?: ProductionTrack;
  actions: readonly BusinessAction[];
}> = {
  AWAITING_CUT_ORDER: {
    stage: "AWAITING_CUT_ORDER",
    status: "NO_STOCK",
    actions: [A.PRODUCTION.CREATE_CUT_ORDER],
  },
  CUT_ORDER_CUTTING: {
    stage: "CUT_ORDER_CREATED",
    status: "CUT_ORDER_CREATED",
    nextTrack: "CUTTING",
    actions: [A.PRODUCTION.START_CUTTING],
  },
  CUT_ORDER_PULLING: {
    stage: "CUT_ORDER_CREATED",
    status: "CUT_ORDER_CREATED",
    nextTrack: "PULLING",
    actions: [A.PRODUCTION.START_PULLING],
  },
  CUTTING: {
    stage: "CUTTING",
    status: "CUTTING",
    actions: [A.PRODUCTION.FINISH_CUTTING],
  },
  PULLING: {
    stage: "PULLING",
    status: "PULLING",
    actions: [A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, A.PRODUCTION.UPLOAD_RECEIPT],
  },
};

const probeCaseId = "ckfritrvg0000kdtwc766fful";
const queue = { kind: "queue" } as const;
const isProductionWork = (stage: string): stage is ProductionWorkKey => Object.hasOwn(PRODUCTION_WORK, stage);
export const and = (...filters: Prisma.OrderWhereInput[]): Prisma.OrderWhereInput => ({ AND: filters });
export const or = (...filters: Prisma.OrderWhereInput[]): Prisma.OrderWhereInput => filters.length ? { OR: filters } : { id: { in: [] } };
export const noCase: Prisma.OrderWhereInput = { productionCases: { none: { closedAt: null } } };
export const stageWhere = (stage: ProductionStage, nextTrack?: ProductionTrack): Prisma.OrderWhereInput => ({
  productionCases: {
    some: {
      closedAt: null,
      cycle: { gt: 0 },
      stage,
      ...(nextTrack ? { nextTrack } : {}),
    },
  },
});
const deliveryReady = noCase;
const openOrder: Prisma.OrderWhereInput = { orderStatus: { notIn: ["CANCELLED", "DELIVERED"] } };
const validOrder: Prisma.OrderWhereInput = { id: { gt: 0 }, createdById: { gt: 0 }, OR: [{ deliveryPersonId: null }, { deliveryPersonId: { gt: 0 } }] };
const orderSelect = {
  id: true, orderCode: true, createdById: true, deliveryPersonId: true, orderStatus: true,
  orderDelivery: true, slaDeadline: true, deliveryAddress: true, vehicleInfo: true,
  parentOrderId: true,
  sourceComplaint: { select: { code: true, resolution: true } },
  productionCases: {
    where: { closedAt: null }, take: 1,
    select: { id: true, orderId: true, cycle: true, stage: true, nextTrack: true, closedAt: true },
  },
} satisfies Prisma.OrderSelect;
export const dashboardWorkSelect = orderSelect;
type WorkRow = Omit<Prisma.OrderGetPayload<{ select: typeof orderSelect }>, "deliveryAddress" | "vehicleInfo"> & {
  deliveryAddress?: string | null;
  vehicleInfo?: string | null;
};
const missingDispatchInfo: Prisma.OrderWhereInput = or(
  { deliveryPersonId: null },
  and(
    { orderDelivery: "DELIVERY" },
    or(
      { deliveryAddress: null },
      { deliveryAddress: "" },
      { vehicleInfo: null },
      { vehicleInfo: "" },
    ),
  ),
);
const hasMissingDispatch = (row: WorkRow) =>
  getMissingPreparedRequirements(row.orderDelivery, {
    deliveryAddress: row.deliveryAddress,
    vehicleInfo: row.vehicleInfo,
    deliveryPersonId: row.deliveryPersonId,
  }).length > 0;
type Rule = { stage: WorkStage; where: Prisma.OrderWhereInput; accepts: (row: WorkRow) => boolean };

type ProductionScope = Extract<ResolvedScope, { kind: "production" }>;

function productionScope(actor: Actor, action: BusinessAction = A.PRODUCTION.DASHBOARD_VIEW) {
  const decision = authorizeBusinessAction(actor, action, queue);
  const scope = decision.allowed && decision.scope.kind === "production" ? decision.scope : null;
  return {
    allowed: !!scope,
    grantsOrderRelations: !!scope && !scope.activeStages,
    scope,
    where: scope ? compileProductionScopeWhere(actor, scope) as Prisma.OrderWhereInput : or(),
  };
}

function recordFor(row: WorkRow) {
  const activeCase = row.productionCases[0];
  return {
    kind: "record" as const,
    record: {
      orderId: row.id,
      createdById: row.createdById,
      deliveryPersonId: row.deliveryPersonId,
      orderStatus: row.orderStatus,
      activeCase: activeCase?.closedAt === null
        ? {
            ...activeCase,
            closedAt: null,
            stage: activeCase.stage as ProductionStage,
            nextTrack: (activeCase.nextTrack as ProductionTrack | null) ?? null,
          }
        : null,
    },
  };
}

export function dashboardWorkPolicy(actor: Actor, mode: "overview" | "personal" = "overview") {
  const personal = mode === "personal";
  const self = { createdById: actor.id, deliveryPersonId: actor.id };
  const orderDashboard = personal
    ? authorizeBusinessAction(actor, A.ORDER.LIST_VIEW, undefined)
    : authorizeBusinessAction(actor, A.DASHBOARD.ORDER_METRICS_READ, undefined);
  const detail = authorizeBusinessAction(actor, A.ORDER.DETAIL_VIEW, self);
  const orderDoor = orderDashboard.allowed;
  const orderScopeWhere = orderDoor && detail.allowed
    ? compileOrderScopeWhere(actor, detail.scope) as Prisma.OrderWhereInput
    : or();
  const order = orderDoor && detail.allowed
    ? and(validOrder, openOrder, orderScopeWhere)
    : or();
  const historyOrder = orderDoor && detail.allowed
    ? and(validOrder, orderScopeWhere)
    : or();
  const orderCanSee = (row: WorkRow) => orderDoor && detail.allowed && authorizeBusinessAction(actor, A.ORDER.DETAIL_VIEW, row).allowed;
  const productionDashboard = productionScope(actor, personal ? A.PRODUCTION.VIEW_QUEUE : A.PRODUCTION.DASHBOARD_VIEW);
  const productionDoor = productionDashboard.allowed;
  const production = productionDoor ? and(openOrder, productionDashboard.where) : or();
  const canSeeProduction = (row: WorkRow) => authorizeBusinessAction(actor, A.PRODUCTION.VIEW_DETAIL, recordFor(row)).allowed;
  const related = or({ createdById: actor.id }, { deliveryPersonId: actor.id });
  const isRelated = (row: WorkRow) => row.createdById === actor.id || row.deliveryPersonId === actor.id;
  const rules: Rule[] = [];
  const add = (stage: WorkStage, where: Prisma.OrderWhereInput, accepts: Rule["accepts"]) => rules.push({ stage, where, accepts });

  const mayTransition = (orderStatus: OrderStatus, toStatus: OrderStatus) =>
    authorizeBusinessAction(actor, A.ORDER.STATUS_TRANSITION, { ...self, orderStatus, toStatus }).allowed;
  const deliveryRules = [
    ["START", "PREPARED", "DELIVERY", "DELIVERING"],
    ["FINISH", "DELIVERING", "DELIVERY", "DELIVERED"],
    ["PICKUP", "PREPARED", "SELF_PICKUP", "DELIVERED"],
  ] as const;
  const isDeliveryStage = (row: WorkRow) => !row.productionCases[0];
  for (const [stage, status, method, toStatus] of deliveryRules) {
    if (!orderDoor || !detail.allowed || !mayTransition(status, toStatus)) continue;
    add(stage, and(order, deliveryReady, { orderStatus: status, orderDelivery: method, deliveryPersonId: actor.id }),
      (row) => row.deliveryPersonId === actor.id && orderCanSee(row) && isDeliveryStage(row) && row.orderStatus === status && row.orderDelivery === method &&
        authorizeBusinessAction(actor, A.ORDER.STATUS_TRANSITION, { ...row, toStatus }).allowed);
  }
  const assignment = (row: Pick<WorkRow, "createdById" | "deliveryPersonId">) =>
    authorizeBusinessAction(actor, A.ORDER.DELIVERY_ASSIGN, { ...row, targetDeliveryPersonId: actor.id + 1 }).allowed;
  const expandCoordinatorDispatch = personal && actor.roleSlug === "coordinator";
  if (orderDoor && detail.allowed && assignment(self)) {
    add(
      "DISPATCH",
      expandCoordinatorDispatch
        ? and(order, missingDispatchInfo)
        : and(order, deliveryReady, { orderStatus: "PREPARED", deliveryPersonId: null }),
      (row) =>
        orderCanSee(row) &&
        assignment(row) &&
        (expandCoordinatorDispatch
          ? hasMissingDispatch(row)
          : row.deliveryPersonId === null && isDeliveryStage(row) && row.orderStatus === "PREPARED"),
    );
  }
  const mayMarkMissing = authorizeBusinessAction(actor, A.PRODUCTION.MARK_NO_STOCK, {
    kind: "record", record: { ...self, orderId: 1, orderStatus: "CREATED", activeCase: null },
  }).allowed;
  if (orderDoor && detail.allowed && (mayMarkMissing || (personal && mayTransition("CREATED", "PREPARING")))) {
    add("CREATED", and(order, noCase, { orderStatus: "CREATED" }), (row) =>
      orderCanSee(row) && row.orderStatus === "CREATED" && !row.productionCases.length &&
      (authorizeBusinessAction(actor, A.PRODUCTION.MARK_NO_STOCK, recordFor(row)).allowed ||
        (personal && authorizeBusinessAction(actor, A.ORDER.STATUS_TRANSITION, { ...row, toStatus: "PREPARING" }).allowed)));
  }
  if (orderDoor && detail.allowed && mayTransition("STOCK_READY", "PREPARING")) {
    add("STOCK_READY", and(order, { orderStatus: "STOCK_READY" }), (row) =>
      row.orderStatus === "STOCK_READY" &&
      (!row.productionCases[0] || row.productionCases[0].stage === "STOCK_READY") &&
      orderCanSee(row) &&
      authorizeBusinessAction(actor, A.ORDER.STATUS_TRANSITION, { ...row, toStatus: "PREPARING" }).allowed);
  }
  if (personal && orderDoor && detail.allowed && mayTransition("PREPARING", "PREPARED")) {
    add("PREPARING", and(order, noCase, { orderStatus: "PREPARING" }), (row) =>
      row.orderStatus === "PREPARING" && !row.productionCases.length && orderCanSee(row) &&
      authorizeBusinessAction(actor, A.ORDER.STATUS_TRANSITION, { ...row, toStatus: "PREPARED" }).allowed);
  }

  const standardProduction = productionScope(actor, A.PRODUCTION.VIEW_QUEUE);
  const viaOrderProduction = standardProduction.grantsOrderRelations;
  const orderProduction = viaOrderProduction ? and(order, standardProduction.where) : or();
  const canReadOrder = orderDoor && detail.allowed;
  const canReadProduction = productionDoor || (canReadOrder && viaOrderProduction);
  const enabledProductionKeys = new Set<ProductionWorkKey>();

  for (const key of Object.keys(PRODUCTION_WORK) as ProductionWorkKey[]) {
    const def = PRODUCTION_WORK[key];
    const probe = {
      kind: "record",
      record: {
        ...self,
        orderId: 1,
        orderStatus: def.status,
        activeCase: {
          id: probeCaseId,
          orderId: 1,
          stage: def.stage,
          nextTrack: def.nextTrack ?? null,
          cycle: 1,
          closedAt: null,
        },
      },
    } as const;
    if (!def.actions.some((action) => authorizeBusinessAction(actor, action, probe).allowed)) continue;
    const canUseOrderTask =
      viaOrderProduction &&
      (key === "AWAITING_CUT_ORDER" || key === "CUT_ORDER_CUTTING" || key === "CUTTING");
    if (!productionDoor && !canUseOrderTask) continue;
    enabledProductionKeys.add(key);
    const stageFilter = key === "AWAITING_CUT_ORDER"
      ? or(stageWhere(def.stage), and(order, noCase))
      : stageWhere(def.stage, def.nextTrack);
    add(
      key,
      and(
        canUseOrderTask ? or(production, orderProduction) : production,
        stageFilter,
        { orderStatus: def.status },
        ...(key === "AWAITING_CUT_ORDER" ? [{ createdById: actor.id }] : []),
      ),
      (row) => {
        const context = recordFor(row);
        const active = row.productionCases[0];
        const stageMatches = (active?.stage ?? "AWAITING_CUT_ORDER") === def.stage;
        const trackMatches = !def.nextTrack || active?.nextTrack === def.nextTrack;
        return row.orderStatus === def.status &&
          stageMatches &&
          trackMatches &&
          (active ? productionDoor || (canUseOrderTask && orderCanSee(row)) : orderCanSee(row)) &&
          canSeeProduction(row) &&
          def.actions.some((action) => authorizeBusinessAction(actor, action, context).allowed);
      },
    );
  }

  const needs = or(...rules.map((rule) => rule.where));
  const excluded = and(openOrder, { NOT: needs });

  // Personal mode ("Công việc của tôi"): strictly forward waiting visibility.
  // An open order appears in "Chờ phối hợp" only when the actor will need to
  // perform a forward workflow action at a later stage on that order.
  type WaitConstraintKey =
    | "all"
    | "order"
    | "prod_grants"
    | "dispatch_unassigned"
    | "assigned_delivery"
    | "assigned_pickup";
  type WaitConstraint = {
    where: Prisma.OrderWhereInput;
    accepts: (row: WorkRow) => boolean;
  };
  const isValidOpenRow = (row: WorkRow) =>
    row.id > 0 &&
    row.createdById > 0 &&
    (row.deliveryPersonId === null || row.deliveryPersonId > 0) &&
    row.orderStatus !== "CANCELLED" &&
    row.orderStatus !== "DELIVERED";
  const prodScopeGrants = productionDashboard.scope && !productionDashboard.scope.activeStages
    ? productionDashboard.scope.grants
    : null;
  const prodGrantsWhere: Prisma.OrderWhereInput = !prodScopeGrants
    ? or()
    : prodScopeGrants.includes("ALL")
      ? and(validOrder, openOrder)
      : and(
          validOrder,
          openOrder,
          or(
            ...(prodScopeGrants.includes("CREATED_BY_ACTOR") ? [{ createdById: actor.id }] : []),
            ...(prodScopeGrants.includes("ASSIGNED_TO_ACTOR") ? [{ deliveryPersonId: actor.id }] : []),
          ),
        );
  const prodGrantsAccept = (row: WorkRow) =>
    Boolean(prodScopeGrants) && (
      prodScopeGrants!.includes("ALL") ||
      (prodScopeGrants!.includes("CREATED_BY_ACTOR") && row.createdById === actor.id) ||
      (prodScopeGrants!.includes("ASSIGNED_TO_ACTOR") && row.deliveryPersonId === actor.id)
    );
  const waitConstraints: Record<WaitConstraintKey, WaitConstraint> = {
    all: {
      where: and(validOrder, openOrder),
      accepts: isValidOpenRow,
    },
    order: {
      where: order,
      accepts: (row) => isValidOpenRow(row) && orderCanSee(row),
    },
    prod_grants: {
      where: prodGrantsWhere,
      accepts: (row) => isValidOpenRow(row) && prodGrantsAccept(row),
    },
    dispatch_unassigned: {
      where: and(order, { deliveryPersonId: null }),
      accepts: (row) => isValidOpenRow(row) && orderCanSee(row) && row.deliveryPersonId === null,
    },
    assigned_delivery: {
      where: and(order, { deliveryPersonId: actor.id, orderDelivery: "DELIVERY" }),
      accepts: (row) =>
        isValidOpenRow(row) && orderCanSee(row) && row.deliveryPersonId === actor.id && row.orderDelivery === "DELIVERY",
    },
    assigned_pickup: {
      where: and(order, { deliveryPersonId: actor.id, orderDelivery: "SELF_PICKUP" }),
      accepts: (row) =>
        isValidOpenRow(row) && orderCanSee(row) && row.deliveryPersonId === actor.id && row.orderDelivery === "SELF_PICKUP",
    },
  };
  const stageForNode = (node: PersonalFlowNode, assignee: "unassigned" | "assigned"): WorkStage => {
    switch (node) {
      case "CREATED": return "CREATED";
      case "AWAITING_CUT_ORDER": return "AWAITING_CUT_ORDER";
      case "CUT_ORDER_CUTTING": return "CUT_ORDER_CUTTING";
      case "CUT_ORDER_PULLING": return "CUT_ORDER_PULLING";
      case "CUTTING": return "CUTTING";
      case "PULLING": return "PULLING";
      case "STOCK_READY": return "STOCK_READY";
      case "PREPARING": return "PREPARING";
      case "PREPARED_DELIVERY": return assignee === "unassigned" ? "DISPATCH" : "START";
      case "PREPARED_PICKUP": return assignee === "unassigned" ? "DISPATCH" : "PICKUP";
      case "DELIVERING": return "FINISH";
    }
  };
  const stageScopedProduction = productionDoor && Boolean(productionDashboard.scope?.activeStages);
  const needsCoverage: Partial<Record<PersonalFlowNode, ReadonlySet<WaitConstraintKey>>> = {};
  const recordNeed = (node: PersonalFlowNode, ...constraints: WaitConstraintKey[]) => {
    const existing = needsCoverage[node] ? new Set(needsCoverage[node]) : new Set<WaitConstraintKey>();
    for (const c of constraints) existing.add(c);
    needsCoverage[node] = existing;
  };
  const isSubsumedByNeeds = (node: PersonalFlowNode, constraint: WaitConstraintKey): boolean => {
    const covered = needsCoverage[node];
    if (!covered) return false;
    if (covered.has("all") || covered.has(constraint)) return true;
    if (covered.has("order") && (
      constraint === "dispatch_unassigned" ||
      constraint === "assigned_delivery" ||
      constraint === "assigned_pickup"
    )) return true;
    return false;
  };

  if (personal) {
    // Record nodes unconditionally handled in `needs` so we never emit dead
    // waiting clauses or zero-only stage count queries for them.
    if (orderDoor && detail.allowed && (mayMarkMissing || mayTransition("CREATED", "PREPARING"))) {
      recordNeed("CREATED", "order");
    }
    if (orderDoor && detail.allowed && mayTransition("STOCK_READY", "PREPARING")) {
      recordNeed("STOCK_READY", "order");
    }
    if (orderDoor && detail.allowed && mayTransition("PREPARING", "PREPARED")) {
      recordNeed("PREPARING", "order");
    }
    if (orderDoor && detail.allowed && assignment(self) && !expandCoordinatorDispatch) {
      recordNeed("PREPARED_DELIVERY", "dispatch_unassigned");
      recordNeed("PREPARED_PICKUP", "dispatch_unassigned");
    }
    if (orderDoor && detail.allowed && mayTransition("PREPARED", "DELIVERING")) {
      recordNeed("PREPARED_DELIVERY", "assigned_delivery");
    }
    if (orderDoor && detail.allowed && mayTransition("PREPARED", "DELIVERED")) {
      recordNeed("PREPARED_PICKUP", "assigned_pickup");
    }
    if (orderDoor && detail.allowed && mayTransition("DELIVERING", "DELIVERED")) {
      recordNeed("DELIVERING", "assigned_delivery");
    }
    const productionNodeFor: Record<ProductionWorkKey, PersonalFlowNode> = {
      AWAITING_CUT_ORDER: "AWAITING_CUT_ORDER",
      CUT_ORDER_CUTTING: "CUT_ORDER_CUTTING",
      CUT_ORDER_PULLING: "CUT_ORDER_PULLING",
      CUTTING: "CUTTING",
      PULLING: "PULLING",
    };
    for (const key of enabledProductionKeys) {
      if (key === "AWAITING_CUT_ORDER") continue; // owner-scoped (createdById === actor.id)
      const node = productionNodeFor[key];
      if (stageScopedProduction) {
        recordNeed(node, "all");
      } else {
        if (productionDoor && prodScopeGrants) recordNeed(node, "prod_grants");
        if (viaOrderProduction && canReadOrder) recordNeed(node, "order");
      }
    }
  }

  const personalWaitingBuckets = new Map<string, {
    node: PersonalFlowNode;
    stage: WorkStage;
    assignee?: "unassigned" | "assigned";
    constraints: Set<WaitConstraintKey>;
  }>();
  const addPersonalWait = (
    target: PersonalFlowNode,
    constraint: WaitConstraintKey,
    assigneeFilter?: "unassigned" | "assigned",
  ) => {
    for (const ancestor of forwardAncestors(target)) {
      if (isSubsumedByNeeds(ancestor, constraint)) continue;
      const isPrepared = ancestor === "PREPARED_DELIVERY" || ancestor === "PREPARED_PICKUP";
      const assignee: "unassigned" | "assigned" | undefined = isPrepared
        ? assigneeFilter ?? (constraint === "dispatch_unassigned" ? "unassigned" : "assigned")
        : undefined;
      const stage = stageForNode(ancestor, assignee ?? "assigned");
      const bucketKey = `${stage}:${ancestor}:${assignee ?? "any"}`;
      let bucket = personalWaitingBuckets.get(bucketKey);
      if (!bucket) {
        bucket = { node: ancestor, stage, assignee, constraints: new Set() };
        personalWaitingBuckets.set(bucketKey, bucket);
      }
      bucket.constraints.add(constraint);
    }
  };

  if (personal) {
    // Stage-scoped production roles (procurement, warehouse) have no broad order
    // grant on upstream stages; grant read-only waiting visibility strictly on
    // forward ancestors of the production step they will execute next.
    const addProductionWait = (key: ProductionWorkKey, target: PersonalFlowNode) => {
      if (!enabledProductionKeys.has(key)) return;
      if (stageScopedProduction) {
        addPersonalWait(target, "all");
        return;
      }
      if (productionDoor && prodScopeGrants) addPersonalWait(target, "prod_grants");
      if (viaOrderProduction && canReadOrder) addPersonalWait(target, "order");
    };
    addProductionWait("CUT_ORDER_CUTTING", "CUT_ORDER_CUTTING");
    addProductionWait("CUTTING", "CUTTING");
    addProductionWait("CUT_ORDER_PULLING", "CUT_ORDER_PULLING");
    addProductionWait("PULLING", "PULLING");

    if (canReadOrder && mayTransition("STOCK_READY", "PREPARING")) {
      addPersonalWait("STOCK_READY", "order");
    }
    if (canReadOrder && mayTransition("PREPARING", "PREPARED")) {
      addPersonalWait("PREPARING", "order");
    }
    if (!expandCoordinatorDispatch && canReadOrder && assignment(self)) {
      addPersonalWait("PREPARED_DELIVERY", "dispatch_unassigned");
      addPersonalWait("PREPARED_PICKUP", "dispatch_unassigned");
    }
    if (canReadOrder && mayTransition("PREPARED", "DELIVERING")) {
      addPersonalWait("PREPARED_DELIVERY", "assigned_delivery");
    }
    if (canReadOrder && mayTransition("PREPARED", "DELIVERED")) {
      addPersonalWait("PREPARED_PICKUP", "assigned_pickup");
    }
    if (canReadOrder && mayTransition("DELIVERING", "DELIVERED")) {
      addPersonalWait("DELIVERING", "assigned_delivery", "assigned");
    }
  }

  const personalWaitingRules: Rule[] = [...personalWaitingBuckets.values()].map((bucket) => {
    const constraintList = bucket.constraints.has("all")
      ? (["all"] as WaitConstraintKey[])
      : [...bucket.constraints];
    const constraintWhere = constraintList.length === 1
      ? waitConstraints[constraintList[0]!].where
      : or(...constraintList.map((key) => waitConstraints[key].where));
    const assigneeWhere: Prisma.OrderWhereInput[] = bucket.assignee === "unassigned"
      ? [{ deliveryPersonId: null }]
      : bucket.assignee === "assigned"
        ? [{ deliveryPersonId: { not: null } }]
        : [];
    return {
      stage: bucket.stage,
      where: and(constraintWhere, personalFlowNodeWhere(bucket.node), ...assigneeWhere),
      accepts: (row: WorkRow) =>
        matchesPersonalFlowNode(row, bucket.node) &&
        (bucket.assignee === "unassigned"
          ? row.deliveryPersonId === null
          : bucket.assignee === "assigned"
            ? row.deliveryPersonId !== null
            : true) &&
        constraintList.some((key) => waitConstraints[key].accepts(row)),
    };
  });
  const personalAwaiting = and(excluded, or(...personalWaitingRules.map((rule) => rule.where)));
  const personalWaitingStages = WORK_STAGES.filter((stage) =>
    personalWaitingRules.some((rule) => rule.stage === stage),
  );

  // Overview mode ("Tổng quan vận hành"): keep existing participation/relation semantics.
  const visibleProduction = or(production, orderProduction);
  const participated = {
    productionCases: { some: { closedAt: null } },
    statusLogs: {
      some: {
        changedById: actor.id,
        typeNotification: { in: ["CREATE_ORDER", "UPDATE_ORDER_STATUS"] },
        toStatus: { in: ["NO_STOCK", "CUT_ORDER_CREATED", "CUTTING", "PULLING", "STOCK_READY"] },
      },
    },
  } satisfies Prisma.OrderWhereInput;
  const waitingProduction = and(visibleProduction, or(related, participated));
  const waitingOrder = and(
    order,
    related,
    deliveryReady,
    { orderStatus: { notIn: ["NO_STOCK", "CUT_ORDER_CREATED", "CUTTING", "PULLING", "STOCK_READY"] } },
    { NOT: waitingProduction },
  );
  const orderWaitingRules = [
    ["DISPATCH", { orderStatus: "PREPARED", deliveryPersonId: null }, (row: WorkRow) => row.orderStatus === "PREPARED" && row.deliveryPersonId === null],
    ["PICKUP", { orderStatus: "PREPARED", orderDelivery: "SELF_PICKUP", deliveryPersonId: { not: null } }, (row: WorkRow) =>
      row.orderStatus === "PREPARED" && row.orderDelivery === "SELF_PICKUP" && row.deliveryPersonId !== null],
    ["START", { orderStatus: "PREPARED", orderDelivery: "DELIVERY", deliveryPersonId: { not: null } }, (row: WorkRow) =>
      row.orderStatus === "PREPARED" && row.orderDelivery === "DELIVERY" && row.deliveryPersonId !== null],
    ["FINISH", { orderStatus: "DELIVERING", orderDelivery: "DELIVERY" }, (row: WorkRow) =>
      row.orderStatus === "DELIVERING" && row.orderDelivery === "DELIVERY"],
  ] satisfies [WorkStage, Prisma.OrderWhereInput, Rule["accepts"]][];
  const awaiting = personal ? personalAwaiting : and(excluded, or(waitingProduction, waitingOrder));
  const historyProductionFor = (scope: ProductionScope | null): Prisma.OrderWhereInput => {
    if (!scope) return or();
    if (!scope.activeStages) return compileProductionScopeWhere(actor, scope, true) as Prisma.OrderWhereInput;
    const stageFilter = scope.cutOrderTrack && scope.activeStages.includes("CUT_ORDER_CREATED")
      ? {
          OR: [
            { stage: "CUT_ORDER_CREATED", nextTrack: scope.cutOrderTrack },
            ...(scope.activeStages.filter((stage) => stage !== "CUT_ORDER_CREATED").length > 0
              ? [{ stage: { in: scope.activeStages.filter((stage) => stage !== "CUT_ORDER_CREATED") } }]
              : []),
          ],
        }
      : { stage: { in: [...scope.activeStages] } };
    return and(validOrder, {
      productionCases: { some: { cycle: { gt: 0 }, ...stageFilter } },
    });
  };
  const historyProduction = or(
    productionDoor ? historyProductionFor(productionDashboard.scope) : or(),
    viaOrderProduction && canReadOrder ? and(historyOrder, historyProductionFor(standardProduction.scope)) : or(),
  );
  const complaintDoor = personal && (
    authorizeBusinessAction(actor, A.COMPLAINT.REVIEW, undefined).allowed ||
    authorizeBusinessAction(actor, A.COMPLAINT.CLOSE, self).allowed
  );
  return {
    personal, allowed: orderDoor || productionDoor || complaintDoor,
    selectDeliveryFields: expandCoordinatorDispatch,
    hideSla: personal && !canReadOrder && !authorizeBusinessAction(actor, A.PRODUCTION.DASHBOARD_VIEW, queue).allowed,
    canReadOrder, canReadProduction, order, historyOrder, needs, awaiting,
    workStages: rules.map((rule) => rule.stage),
    waitingStages: personal
      ? personalWaitingStages
      : WORK_STAGES.filter((stage) =>
          (orderDoor && (stage === "COORDINATION" || orderWaitingRules.some(([key]) => key === stage))) ||
          (canReadProduction && (stage === "STOCK_READY" || isProductionWork(stage)))),
    historyProduction,
    workWhere(stage?: WorkStage) {
      if (!stage) return needs;
      const index = rules.findIndex((rule) => rule.stage === stage);
      return index < 0 ? or() : index === 0 ? rules[0].where
        : and(rules[index].where, { NOT: or(...rules.slice(0, index).map((rule) => rule.where)) });
    },
    awaitingWhere(stage?: WorkStage) {
      if (!stage) return awaiting;
      if (personal) {
        const matching = personalWaitingRules.filter((rule) => rule.stage === stage);
        return matching.length ? and(excluded, or(...matching.map((rule) => rule.where))) : or();
      }
      if (stage === "COORDINATION") return and(excluded, waitingOrder, { NOT: or(...orderWaitingRules.map(([, where]) => where)) });
      const orderStage = orderWaitingRules.find(([key]) => key === stage);
      if (orderStage) return and(excluded, waitingOrder, orderStage[1]);
      if (!isProductionWork(stage) && stage !== "STOCK_READY") return or();
      if (stage === "STOCK_READY") return and(excluded, waitingProduction, stageWhere("STOCK_READY"));
      const def = PRODUCTION_WORK[stage];
      return and(
        excluded,
        waitingProduction,
        stage === "AWAITING_CUT_ORDER"
          ? or(stageWhere(def.stage), and(noCase, { orderStatus: "NO_STOCK" }))
          : stageWhere(def.stage, def.nextTrack),
      );
    },
    workStage(row: WorkRow) { return rules.find((rule) => rule.accepts(row))?.stage; },
    hasMultipleWorkActions(row: WorkRow) {
      let matched = 0;
      for (const rule of rules) {
        if (rule.accepts(row) && ++matched > 1) return true;
      }
      return false;
    },
    waitingStage(row: WorkRow): WorkStage | undefined {
      if (personal) {
        return personalWaitingRules.find((rule) => rule.accepts(row))?.stage;
      }
      if ((productionDoor || (viaOrderProduction && orderCanSee(row))) && canSeeProduction(row)) {
        const active = row.productionCases[0];
        if (!active) return "AWAITING_CUT_ORDER";
        if (active.stage === "CUT_ORDER_CREATED") {
          return active.nextTrack === "CUTTING" ? "CUT_ORDER_CUTTING" : "CUT_ORDER_PULLING";
        }
        return active.stage as WorkStage;
      }
      return orderCanSee(row) && isRelated(row) && isDeliveryStage(row)
        ? orderWaitingRules.find(([, , accepts]) => accepts(row))?.[0] ?? "COORDINATION" : undefined;
    },
    isValid: (row: WorkRow) => isValidProductionRecord(recordFor(row).record),
  };
}
