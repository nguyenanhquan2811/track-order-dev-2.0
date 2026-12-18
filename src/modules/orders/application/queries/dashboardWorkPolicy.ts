import "server-only";

import type { OrderStatus, Prisma } from "@prisma/client";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A, type ProductionStage } from "@/lib/authorization/business-actions";
import { compileOrderScopeWhere } from "@/lib/authorization/scopes/order-scope.server";
import { compileProductionScopeWhere, isValidProductionRecord } from "@/lib/authorization/scopes/production-scope.server";
import type { Actor } from "@/modules/authz/domain/actor";

// Queue stages describe the next real workspace task. CUT is not a production
// action: an authorized order actor continues in the delivery workspace.
const PRODUCTION_WORK = {
  AWAITING_CUT_ORDER: [A.PRODUCTION.CREATE_CUT_ORDER],
  CUT_ORDER_CREATED: [A.PRODUCTION.CONFIRM_SUPPLIER_ORDER],
  SUPPLIER_ORDERED: [A.PRODUCTION.START_PULLING],
  PULLING: [A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, A.PRODUCTION.UPLOAD_RECEIPT],
  WAREHOUSE_RECEIVED: [A.PRODUCTION.START_CUTTING],
  CUTTING: [A.PRODUCTION.FINISH_CUTTING],
} as const;
export const WORK_STAGES = [
  "CREATED", "AWAITING_CUT_ORDER", "CUT_ORDER_CREATED", "SUPPLIER_ORDERED", "PULLING",
  "WAREHOUSE_RECEIVED", "CUTTING", "CUT", "PREPARING", "DISPATCH", "START", "FINISH", "PICKUP", "COORDINATION",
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
const deliveryReady = or(noCase, stageWhere("CUT"));
const openOrder: Prisma.OrderWhereInput = { orderStatus: { notIn: ["CANCELLED", "DELIVERED"] } };
const validOrder: Prisma.OrderWhereInput = { id: { gt: 0 }, createdById: { gt: 0 }, OR: [{ deliveryPersonId: null }, { deliveryPersonId: { gt: 0 } }] };
const orderSelect = {
  id: true, orderCode: true, createdById: true, deliveryPersonId: true, orderStatus: true,
  orderDelivery: true, slaDeadline: true,
  productionCases: {
    where: { closedAt: null }, take: 1,
    select: { id: true, orderId: true, cycle: true, stage: true, closedAt: true },
  },
} satisfies Prisma.OrderSelect;
export { orderSelect as dashboardWorkSelect };
export type WorkRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type Rule = { stage: WorkStage; where: Prisma.OrderWhereInput; accepts: (row: WorkRow) => boolean };

function productionScope(actor: Actor, action: typeof A.PRODUCTION.DASHBOARD_VIEW | typeof A.PRODUCTION.VIEW_QUEUE) {
  const decision = authorizeBusinessAction(actor, action, queue);
  return decision.allowed && decision.scope.kind === "production"
    ? { where: compileProductionScopeWhere(actor, decision.scope) as Prisma.OrderWhereInput, grantsOrderRelations: !decision.scope.activeStages }
    : { where: or(), grantsOrderRelations: false };
}

function recordFor(row: WorkRow) {
  const activeCase = row.productionCases[0];
  return { kind: "record", record: {
    ...row, orderId: row.id,
    activeCase: activeCase?.closedAt === null ? { ...activeCase, closedAt: null, stage: activeCase.stage as ProductionStage } : null,
  } } as const;
}

export function dashboardWorkPolicy(actor: Actor, surface: "dashboard" | "personal" = "dashboard") {
  const personal = surface === "personal";
  const orderDoor = authorizeBusinessAction(actor, personal ? A.ORDER.LIST_VIEW : A.DASHBOARD.PAGE_VIEW, undefined).allowed;
  const productionAction = personal ? A.PRODUCTION.VIEW_QUEUE : A.PRODUCTION.DASHBOARD_VIEW;
  const productionDoor = authorizeBusinessAction(actor, productionAction, queue).allowed;
  // Evaluate policy with a valid related order to obtain the permission and its
  // compatible scope; the compiled predicate, not the sample, selects actual rows.
  const self = { createdById: actor.id, deliveryPersonId: actor.id };
  const detail = authorizeBusinessAction(actor, A.ORDER.DETAIL_VIEW, self);
  const list = authorizeBusinessAction(actor, A.ORDER.LIST_VIEW, undefined);
  const order = orderDoor && detail.allowed ? and(validOrder, compileOrderScopeWhere(actor, detail.scope),
    ...(personal && list.allowed ? [compileOrderScopeWhere(actor, list.scope)] : [])) : or();
  const orderCanSee = (row: WorkRow) => orderDoor && authorizeBusinessAction(actor, A.ORDER.DETAIL_VIEW, row).allowed;
  const production = productionScope(actor, productionAction).where;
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
  const isDeliveryStage = (row: WorkRow) => !row.productionCases[0] || row.productionCases[0].stage === "CUT";
  for (const [stage, status, method, toStatus] of deliveryRules) {
    if (!orderDoor || !detail.allowed || !mayTransition(status, toStatus)) continue;
    add(stage, and(order, deliveryReady, { orderStatus: status, orderDelivery: method, deliveryPersonId: actor.id }),
      (row) => row.deliveryPersonId === actor.id && orderCanSee(row) && isDeliveryStage(row) && row.orderStatus === status && row.orderDelivery === method &&
        authorizeBusinessAction(actor, A.ORDER.STATUS_TRANSITION, { ...row, toStatus }).allowed);
  }
  const assignment = (row: Pick<WorkRow, "createdById" | "deliveryPersonId">) =>
    authorizeBusinessAction(actor, A.ORDER.DELIVERY_ASSIGN, { ...row, targetDeliveryPersonId: actor.id + 1 }).allowed;
  if (orderDoor && detail.allowed && assignment(self)) {
    // Reassignment remains available on the order, not as unfinished work.
    add("DISPATCH", and(order, deliveryReady, { orderStatus: "PREPARED", deliveryPersonId: null }),
      (row) => row.deliveryPersonId === null && orderCanSee(row) && isDeliveryStage(row) && row.orderStatus === "PREPARED" && assignment(row));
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
  if (personal && orderDoor && detail.allowed && mayTransition("PREPARING", "PREPARED")) {
    add("PREPARING", and(order, noCase, { orderStatus: "PREPARING" }), (row) =>
      row.orderStatus === "PREPARING" && !row.productionCases.length && orderCanSee(row) &&
      authorizeBusinessAction(actor, A.ORDER.STATUS_TRANSITION, { ...row, toStatus: "PREPARED" }).allowed);
  }

  // The order door cannot query a production team's dashboard scope. It can
  // surface a real task for an already readable order only when the current
  // production detail AND the specific write capability also allow the actor.
  const standardProduction = productionScope(actor, A.PRODUCTION.VIEW_QUEUE);
  // Never use the order door as a fallback grant for the production teams.
  const viaOrderProduction = standardProduction.grantsOrderRelations;
  const orderProduction = viaOrderProduction ? and(order, standardProduction.where) : or();
  const canReadOrder = orderDoor && detail.allowed;
  const canReadProduction = productionDoor || (canReadOrder && viaOrderProduction);
  for (const stage of Object.keys(PRODUCTION_WORK).filter(isProductionWork)) {
    const actions = PRODUCTION_WORK[stage];
    const status = stage === "CUTTING" ? "PREPARING" : "NO_STOCK";
    const probe = { kind: "record", record: {
      ...self, orderId: 1, orderStatus: status,
      activeCase: { id: probeCaseId, orderId: 1, stage, cycle: 1, closedAt: null },
    } } as const;
    if (!actions.some((action) => authorizeBusinessAction(actor, action, probe).allowed)) continue;
    const canUseOrderTask = viaOrderProduction && (stage === "AWAITING_CUT_ORDER" || stage === "WAREHOUSE_RECEIVED" || stage === "CUTTING");
    if (!productionDoor && !canUseOrderTask) continue;
    const stageFilter = stage === "AWAITING_CUT_ORDER" ? or(stageWhere(stage), and(order, noCase)) : stageWhere(stage);
    add(stage, and(canUseOrderTask ? or(production, orderProduction) : production, stageFilter, { orderStatus: status },
      ...(stage === "AWAITING_CUT_ORDER" ? [{ createdById: actor.id }] : [])), (row) => {
      const context = recordFor(row);
      return (row.productionCases[0]?.stage ?? "AWAITING_CUT_ORDER") === stage &&
        (row.productionCases[0] ? productionDoor || (canUseOrderTask && orderCanSee(row)) : orderCanSee(row)) &&
        canSeeProduction(row) && actions.some((action) => authorizeBusinessAction(actor, action, context).allowed);
    });
  }

  // Assign a single primary step per order, including actors who can both
  // dispatch and deliver it. Use exactly the same priority in SQL and rendering.
  const needs = or(...rules.map((rule) => rule.where));
  const visibleProduction = or(production, orderProduction);
  const participated = { productionCases: { some: {
    closedAt: null, events: { some: { actorId: actor.id, toStage: { not: null } } },
  } } } satisfies Prisma.OrderWhereInput;
  const waitingProduction = and(visibleProduction, or(related, participated));
  const waitingOrder = and(order, related, deliveryReady, { orderStatus: { not: "NO_STOCK" } }, { NOT: waitingProduction });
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
  return {
    personal, allowed: orderDoor || productionDoor,
    // Old queue access alone must not reveal a deadline through sort order or filters.
    hideSla: personal && (actor.roleSlug === "warehouse" || (productionDoor &&
      !authorizeBusinessAction(actor, A.PRODUCTION.DASHBOARD_VIEW, queue).allowed && (!canReadOrder || !viaOrderProduction))),
    canReadOrder, canReadProduction, order, needs, awaiting,
    workStages: rules.map((rule) => rule.stage),
    waitingStages: WORK_STAGES.filter((stage) => (orderDoor && (stage === "COORDINATION" || orderWaitingRules.some(([key]) => key === stage))) ||
      (canReadProduction && (stage === "CUT" || isProductionWork(stage)))),
    // No historical production activity bypasses current stage visibility.
    historyProduction: or(production, orderProduction),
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
      if (!isProductionWork(stage) && stage !== "CUT") return or();
      return and(excluded, waitingProduction, stage === "AWAITING_CUT_ORDER"
        ? or(stageWhere(stage), and(noCase, { orderStatus: "NO_STOCK" })) : stageWhere(stage));
    },
    workStage(row: WorkRow) { return rules.find((rule) => rule.accepts(row))?.stage; },
    waitingStage(row: WorkRow): WorkStage | undefined {
      if ((productionDoor || (viaOrderProduction && orderCanSee(row))) && canSeeProduction(row)) return (row.productionCases[0]?.stage ?? "AWAITING_CUT_ORDER") as WorkStage;
      return orderCanSee(row) && isRelated(row) && isDeliveryStage(row)
        ? orderWaitingRules.find(([, , accepts]) => accepts(row))?.[0] ?? "COORDINATION" : undefined;
    },
    isValid: (row: WorkRow) => isValidProductionRecord(recordFor(row).record),
  };
}
