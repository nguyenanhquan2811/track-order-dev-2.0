import "server-only";
import { PERMISSIONS } from "@/permissions/registry";
import { BUSINESS_POLICY_REGISTRY } from "../business-policy-registry.server";
import { isOrderInResolvedScope, resolveOrderScope } from "./order-scope.server";
import type { AuthorizationSubject } from "../subject";
import type { BusinessAction, ProductionActionContext, ProductionOrderStatus, ProductionRecordContext, ProductionStage } from "../business-actions";
import type { ResolvedScope } from "../decision";
import { BUSINESS_ACTIONS as A } from "../business-actions";

type ProductionScope = Extract<ResolvedScope, { kind: "production" }>;
const NONE: ProductionScope = { kind: "production", grants: [] };
const ALL: ProductionScope = { kind: "production", grants: ["ALL"] };
const OWN: ProductionScope = { kind: "production", grants: ["CREATED_BY_ACTOR"] };
const WAREHOUSE_STAGES: readonly ProductionStage[] = ["PULLING", "WAREHOUSE_RECEIVED", "STOCK_READY"];
const PROCUREMENT_STAGES: readonly ProductionStage[] = ["CUT_ORDER_CREATED", "SUPPLIER_ORDERED", ...WAREHOUSE_STAGES];
// Prisma cuid() v1 shape. The case identity migration enforces it for persisted rows.
const PRODUCTION_CASE_ID = /^c[0-9a-z]{24,29}$/;

const STAGES = new Set<ProductionStage>([
  "AWAITING_CUT_ORDER",
  "CUT_ORDER_CREATED",
  "SUPPLIER_ORDERED",
  "PULLING",
  "WAREHOUSE_RECEIVED",
  "STOCK_READY",
]);
const ORDER_STATES = new Set<ProductionOrderStatus>([
  "CREATED",
  "NO_STOCK",
  "CUT_ORDER_CREATED",
  "SUPPLIER_ORDERED",
  "PULLING",
  "WAREHOUSE_RECEIVED",
  "STOCK_READY",
  "PREPARING",
  "CANCELLED",
  "PREPARED",
  "DELIVERING",
  "DELIVERED",
]);

const STAGE_FOR_ACTION: Partial<Record<BusinessAction, ProductionStage>> = {
  [A.PRODUCTION.CREATE_CUT_ORDER]: "AWAITING_CUT_ORDER",
  [A.PRODUCTION.CONFIRM_SUPPLIER_ORDER]: "CUT_ORDER_CREATED",
  [A.PRODUCTION.START_PULLING]: "SUPPLIER_ORDERED",
  [A.PRODUCTION.UPLOAD_RECEIPT]: "PULLING",
  [A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT]: "PULLING",
  [A.PRODUCTION.CONFIRM_STOCK_READY]: "WAREHOUSE_RECEIVED",
};

const EXPECTED_STATUS_FOR_STAGE: Readonly<Record<ProductionStage, ProductionOrderStatus>> = {
  AWAITING_CUT_ORDER: "NO_STOCK",
  CUT_ORDER_CREATED: "CUT_ORDER_CREATED",
  SUPPLIER_ORDERED: "SUPPLIER_ORDERED",
  PULLING: "PULLING",
  WAREHOUSE_RECEIVED: "WAREHOUSE_RECEIVED",
  STOCK_READY: "STOCK_READY",
};

export function isValidProductionRecord(record: ProductionRecordContext): boolean {
  if (
    !record ||
    typeof record !== "object" ||
    !Number.isSafeInteger(record.orderId) ||
    record.orderId <= 0 ||
    !Number.isSafeInteger(record.createdById) ||
    record.createdById <= 0 ||
    !(record.deliveryPersonId === null || (Number.isSafeInteger(record.deliveryPersonId) && record.deliveryPersonId > 0)) ||
    !ORDER_STATES.has(record.orderStatus)
  ) {
    return false;
  }
  const c = record.activeCase;
  if (c === null) return true;
  return Boolean(
    c &&
    typeof c === "object" &&
    typeof c.id === "string" &&
    PRODUCTION_CASE_ID.test(c.id) &&
    c.orderId === record.orderId &&
    Number.isSafeInteger(c.cycle) &&
    c.cycle > 0 &&
    STAGES.has(c.stage) &&
    c.closedAt === null
  );
}

function coordinatorOrderScope(subject: AuthorizationSubject) {
  const detail = BUSINESS_POLICY_REGISTRY[A.ORDER.DETAIL_VIEW];
  return resolveOrderScope(subject, detail.compatibleScopeGrants ?? [], A.ORDER.DETAIL_VIEW);
}

function canCoordinate(subject: AuthorizationSubject, record: ProductionRecordContext): boolean {
  if (subject.roleSlug === "admin") return true;
  return (
    subject.roleSlug === "coordinator" &&
    subject.permissions.includes(PERMISSIONS.ORDER.VIEW_DETAIL) &&
    isOrderInResolvedScope(subject, record, coordinatorOrderScope(subject))
  );
}

function visibilityScope(subject: AuthorizationSubject): ProductionScope {
  switch (subject.roleSlug) {
    case "admin":
      return ALL;
    case "procurement":
      return { ...NONE, activeStages: PROCUREMENT_STAGES };
    case "warehouse":
      return { ...NONE, activeStages: WAREHOUSE_STAGES };
    case "coordinator": {
      if (!subject.permissions.includes(PERMISSIONS.ORDER.VIEW_DETAIL)) return NONE;
      const scope = coordinatorOrderScope(subject);
      if (scope.kind === "all") return ALL;
      if (scope.kind !== "order") return NONE;
      return { ...NONE, grants: scope.grants.filter((grant) => grant === "CREATED_BY_ACTOR" || grant === "ASSIGNED_TO_ACTOR") };
    }
    default:
      return OWN;
  }
}

export function canSeeProductionRecord(subject: AuthorizationSubject, record: ProductionRecordContext): boolean {
  if (!isValidProductionRecord(record)) return false;
  if (record.orderStatus === "DELIVERED" || record.orderStatus === "CANCELLED") return false;
  if (record.activeCase === null && record.orderStatus !== "NO_STOCK") return false;
  const scope = visibilityScope(subject);
  if (scope.activeStages) return record.activeCase !== null && scope.activeStages.includes(record.activeCase.stage);
  return (
    scope.grants.includes("ALL") ||
    (scope.grants.includes("CREATED_BY_ACTOR") && record.createdById === subject.id) ||
    (scope.grants.includes("ASSIGNED_TO_ACTOR") && record.deliveryPersonId === subject.id)
  );
}

export function resolveProductionScope(subject: AuthorizationSubject, context: ProductionActionContext, action: BusinessAction): ProductionScope {
  if (context.kind === "supplier_catalog") return NONE;
  if (context.kind === "queue") return action === A.PRODUCTION.VIEW_QUEUE || action === A.PRODUCTION.DASHBOARD_VIEW ? visibilityScope(subject) : NONE;
  if (context.kind !== "record" || !isValidProductionRecord(context.record)) return NONE;
  const record = context.record;
  if (action === A.PRODUCTION.VIEW_DETAIL) return canSeeProductionRecord(subject, record) ? visibilityScope(subject) : NONE;
  if (action === A.PRODUCTION.MARK_NO_STOCK) {
    return record.orderStatus === "CREATED" && record.activeCase === null && canCoordinate(subject, record) ? visibilityScope(subject) : NONE;
  }
  if (action === A.PRODUCTION.CREATE_CUT_ORDER) {
    // Supports both cycle 1 (case already opened at AWAITING_CUT_ORDER) and cycle 2+ (order rolled back from PREPARED/PREPARING to NO_STOCK).
    return record.orderStatus === "NO_STOCK" &&
      record.createdById === subject.id &&
      (record.activeCase === null || record.activeCase.stage === "AWAITING_CUT_ORDER")
      ? OWN
      : NONE;
  }

  const requiredStage = STAGE_FOR_ACTION[action];
  if (!requiredStage || !record.activeCase || record.activeCase.stage !== requiredStage) return NONE;
  if (record.orderStatus !== EXPECTED_STATUS_FOR_STAGE[requiredStage]) return NONE;
  switch (action) {
    case A.PRODUCTION.CONFIRM_SUPPLIER_ORDER:
    case A.PRODUCTION.START_PULLING:
      return subject.roleSlug === "procurement" || subject.roleSlug === "admin" ? visibilityScope(subject) : NONE;
    case A.PRODUCTION.UPLOAD_RECEIPT:
    case A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT:
      return subject.roleSlug === "warehouse" || subject.roleSlug === "admin" ? visibilityScope(subject) : NONE;
    case A.PRODUCTION.CONFIRM_STOCK_READY:
      return canCoordinate(subject, record) ? visibilityScope(subject) : NONE;
    default:
      return NONE;
  }
}

/** Filter the internal Order query before pagination, using the same scopes as detail. */
export function compileProductionScopeWhere(subject: AuthorizationSubject, scope: ProductionScope, includeClosed = false): Record<string, unknown> {
  const validOrder: Record<string, unknown> = {
    id: { gt: 0 },
    createdById: { gt: 0 },
    ...(includeClosed ? {} : { orderStatus: { notIn: ["DELIVERED", "CANCELLED"] } }),
    OR: [{ deliveryPersonId: null }, { deliveryPersonId: { gt: 0 } }],
  };
  const activeCase = { closedAt: null };
  const validActiveCase = {
    ...activeCase,
    cycle: { gt: 0 },
    stage: { in: scope.activeStages ? [...scope.activeStages] : [...STAGES] },
  };
  const withValidCase = { productionCases: { some: validActiveCase } };
  if (scope.activeStages) return { AND: [validOrder, withValidCase] };
  const inProduction = includeClosed
    ? { productionCases: { some: { cycle: { gt: 0 }, stage: { in: [...STAGES, "CUTTING", "CUT"] } } } }
    : { OR: [withValidCase, { orderStatus: "NO_STOCK", productionCases: { none: activeCase } }] };
  if (scope.grants.includes("ALL")) return { AND: [validOrder, inProduction] };
  const relationships: Record<string, unknown>[] = [];
  if (scope.grants.includes("CREATED_BY_ACTOR")) relationships.push({ createdById: subject.id });
  if (scope.grants.includes("ASSIGNED_TO_ACTOR")) relationships.push({ deliveryPersonId: subject.id });
  return relationships.length === 0 ? { OR: [] } : { AND: [validOrder, inProduction, { OR: relationships }] };
}
export const PRODUCTION_VIEW_PERMISSION = PERMISSIONS.PRODUCTION.VIEW;
