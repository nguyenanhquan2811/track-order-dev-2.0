import "server-only";

import type { OrderStatus, Prisma } from "@prisma/client";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A, type BusinessAction, type ProductionOrderStatus, type ProductionStage } from "@/lib/authorization/business-actions";
import type { ResolvedScope } from "@/lib/authorization/decision";
import { compileOrderScopeWhere } from "@/lib/authorization/scopes/order-scope.server";
import { compileProductionScopeWhere, isValidProductionRecord } from "@/lib/authorization/scopes/production-scope.server";
import type { Actor } from "@/modules/authz/domain/actor";
import { getMissingPreparedRequirements } from "@/modules/orders/domain/preparedRequirements";

// Queue stages describe the next real workspace task. STOCK_READY transitions
// into PREPARING via the order status workflow and closes the production case.
const PRODUCTION_WORK = {
  AWAITING_CUT_ORDER: [A.PRODUCTION.CREATE_CUT_ORDER],
  CUT_ORDER_CREATED: [A.PRODUCTION.CONFIRM_SUPPLIER_ORDER],
  SUPPLIER_ORDERED: [A.PRODUCTION.START_PULLING],
  PULLING: [A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, A.PRODUCTION.UPLOAD_RECEIPT],
  WAREHOUSE_RECEIVED: [A.PRODUCTION.CONFIRM_STOCK_READY],
} as const;

const STATUS_FOR_PRODUCTION_STAGE: Readonly<Record<ProductionStage, ProductionOrderStatus>> = {
  AWAITING_CUT_ORDER: "NO_STOCK",
  CUT_ORDER_CREATED: "CUT_ORDER_CREATED",
  SUPPLIER_ORDERED: "SUPPLIER_ORDERED",
  PULLING: "PULLING",
  WAREHOUSE_RECEIVED: "WAREHOUSE_RECEIVED",
  STOCK_READY: "STOCK_READY",
};

export const WORK_STAGES = [
  "CREATED",
  "AWAITING_CUT_ORDER",
  "CUT_ORDER_CREATED",
  "SUPPLIER_ORDERED",
  "PULLING",
  "WAREHOUSE_RECEIVED",
  "STOCK_READY",
  "PREPARING",
  "DISPATCH",
  "START",
  "FINISH",
  "PICKUP",
  "COORDINATION",
] as const;
export type WorkStage = typeof WORK_STAGES[number];
const probeCaseId = "ckfritrvg0000kdtwc766fful";
const queue = { kind: "queue" } as const;
const isProductionWork = (stage: string): stage is keyof typeof PRODUCTION_WORK => Object.hasOwn(PRODUCTION_WORK, stage);
export const and = (...filters: Prisma.OrderWhereInput[]): Prisma.OrderWhereInput => ({ AND: filters });
export const or = (...filters: Prisma.OrderWhereInput[]): Prisma.OrderWhereInput => filters.length ? { OR: filters } : { id: { in: [] } };
export const noCase: Prisma.OrderWhereInput = { productionCases: { none: { closedAt: null } } };
export const stageWhere = (stage: ProductionStage): Prisma.OrderWhereInput => ({
  productionCases: { some: { closedAt: null, cycle: { gt: 0 }, stage } },
});
const deliveryReady = noCase;
const openOrder: Prisma.OrderWhereInput = { orderStatus: { notIn: ["CANCELLED", "DELIVERED"] } };
const validOrder: Prisma.OrderWhereInput = { id: { gt: 0 }, createdById: { gt: 0 }, OR: [{ deliveryPersonId: null }, { deliveryPersonId: { gt: 0 } }] };
const orderSelect = {
  id: true, orderCode: true, createdById: true, deliveryPersonId: true, orderStatus: true,
  orderDelivery: true, slaDeadline: true, deliveryAddress: true, vehicleInfo: true,
  productionCases: {
    where: { closedAt: null }, take: 1,
    select: { id: true, orderId: true, cycle: true, stage: true, closedAt: true },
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
      activeCase: activeCase?.closedAt === null ? { ...activeCase, closedAt: null, stage: activeCase.stage as ProductionStage } : null,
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
  for (const stage of Object.keys(PRODUCTION_WORK).filter(isProductionWork)) {
    const actions = PRODUCTION_WORK[stage];
    const status = STATUS_FOR_PRODUCTION_STAGE[stage];
    const probe = { kind: "record", record: {
      ...self, orderId: 1, orderStatus: status,
      activeCase: { id: probeCaseId, orderId: 1, stage, cycle: 1, closedAt: null },
    } } as const;
    if (!actions.some((action) => authorizeBusinessAction(actor, action, probe).allowed)) continue;
    const canUseOrderTask = viaOrderProduction && (stage === "AWAITING_CUT_ORDER" || stage === "WAREHOUSE_RECEIVED");
    if (!productionDoor && !canUseOrderTask) continue;
    const stageFilter = stage === "AWAITING_CUT_ORDER" ? or(stageWhere(stage), and(order, noCase)) : stageWhere(stage);
    add(stage, and(canUseOrderTask ? or(production, orderProduction) : production, stageFilter, { orderStatus: status },
      ...(stage === "AWAITING_CUT_ORDER" ? [{ createdById: actor.id }] : [])), (row) => {
      const context = recordFor(row);
      return row.orderStatus === status &&
        (row.productionCases[0]?.stage ?? "AWAITING_CUT_ORDER") === stage &&
        (row.productionCases[0] ? productionDoor || (canUseOrderTask && orderCanSee(row)) : orderCanSee(row)) &&
        canSeeProduction(row) && actions.some((action) => authorizeBusinessAction(actor, action, context).allowed);
    });
  }

  const needs = or(...rules.map((rule) => rule.where));
  const visibleProduction = or(production, orderProduction);
  const participated = { productionCases: { some: {
    closedAt: null, events: { some: { actorId: actor.id, toStage: { not: null } } },
  } } } satisfies Prisma.OrderWhereInput;
  const waitingProduction = and(visibleProduction, or(related, participated));
  const waitingOrder = and(
    order,
    related,
    deliveryReady,
    { orderStatus: { notIn: ["NO_STOCK", "CUT_ORDER_CREATED", "SUPPLIER_ORDERED", "PULLING", "WAREHOUSE_RECEIVED", "STOCK_READY"] } },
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
  const excluded = and(openOrder, { NOT: needs });
  const awaiting = and(excluded, or(waitingProduction, waitingOrder));
  const historyProductionFor = (scope: ProductionScope | null): Prisma.OrderWhereInput => {
    if (!scope) return or();
    // Preserve actor/role stage constraints while allowing closed cases and terminal orders in history.
    if (!scope.activeStages) return compileProductionScopeWhere(actor, scope, true) as Prisma.OrderWhereInput;
    return and(validOrder, {
      productionCases: { some: { cycle: { gt: 0 }, stage: { in: [...scope.activeStages] } } },
    });
  };
  const historyProduction = or(
    productionDoor ? historyProductionFor(productionDashboard.scope) : or(),
    viaOrderProduction && canReadOrder ? and(historyOrder, historyProductionFor(standardProduction.scope)) : or(),
  );
  return {
    personal, allowed: orderDoor || productionDoor,
    selectDeliveryFields: expandCoordinatorDispatch,
    hideSla: personal && (actor.roleSlug === "warehouse" || (productionDoor &&
      !authorizeBusinessAction(actor, A.PRODUCTION.DASHBOARD_VIEW, queue).allowed && (!canReadOrder || !viaOrderProduction))),
    canReadOrder, canReadProduction, order, historyOrder, needs, awaiting,
    workStages: rules.map((rule) => rule.stage),
    waitingStages: WORK_STAGES.filter((stage) => (orderDoor && (stage === "COORDINATION" || orderWaitingRules.some(([key]) => key === stage))) ||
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
      if (stage === "COORDINATION") return and(excluded, waitingOrder, { NOT: or(...orderWaitingRules.map(([, where]) => where)) });
      const orderStage = orderWaitingRules.find(([key]) => key === stage);
      if (orderStage) return and(excluded, waitingOrder, orderStage[1]);
      if (!isProductionWork(stage) && stage !== "STOCK_READY") return or();
      return and(excluded, waitingProduction, stage === "AWAITING_CUT_ORDER"
        ? or(stageWhere(stage), and(noCase, { orderStatus: "NO_STOCK" })) : stageWhere(stage));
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
      if ((productionDoor || (viaOrderProduction && orderCanSee(row))) && canSeeProduction(row)) return (row.productionCases[0]?.stage ?? "AWAITING_CUT_ORDER") as WorkStage;
      return orderCanSee(row) && isRelated(row) && isDeliveryStage(row)
        ? orderWaitingRules.find(([, , accepts]) => accepts(row))?.[0] ?? "COORDINATION" : undefined;
    },
    isValid: (row: WorkRow) => isValidProductionRecord(recordFor(row).record),
  };
}
