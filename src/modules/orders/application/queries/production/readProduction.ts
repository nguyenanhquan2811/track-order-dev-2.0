import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS, type ProductionRecordContext } from "@/lib/authorization/business-actions";
import { compileProductionScopeWhere } from "@/lib/authorization/scopes/production-scope.server";
import { AuthorizationError, requireActor, type Actor } from "@/modules/authz";
import { buildOrderVisibilityWhere } from "@/modules/authz/policies/orderVisibility";
import type { ProductionAction, ProductionStage } from "../../../domain/productionStateMachine";

const P = BUSINESS_ACTIONS.PRODUCTION;
const queueContext = { kind: "queue" } as const;
const catalogContext = { kind: "supplier_catalog" } as const;
const orderIdSchema = z.number().int().positive().max(2_147_483_647);
const caseIdSchema = z.string().regex(/^c[0-9a-z]{24,29}$/);
const limit = z.number().int().min(1).max(50).default(20);
const queueInput = z.object({ limit, beforeOrderId: orderIdSchema.optional() }).strict();
const supplierInput = z.object({ limit, afterSupplierId: caseIdSchema.optional(), search: z.string().trim().max(100).optional() }).strict();

const caseIdentity = { id: true, orderId: true, cycle: true, version: true, stage: true, closedAt: true } as const;
const orderIdentity = { id: true, orderCode: true, version: true, orderStatus: true, createdById: true, deliveryPersonId: true } as const;
const supplierSelect = { id: true, name: true } as const;
const productionHistorySelect = {
  cycle: true,
  events: {
    orderBy: { version: "desc" },
    select: {
      id: true, version: true, action: true, fromStage: true, toStage: true, createdAt: true, actorId: true,
      actor: { select: { name: true } },
    },
  },
} satisfies Prisma.OrderProductionCaseSelect;
type CaseHistory = Prisma.OrderProductionCaseGetPayload<{ select: typeof productionHistorySelect }>;
export type ProductionHistoryEntry = Omit<CaseHistory["events"][number], "actor"> & { cycle: number; actorName: string | null };

function historyEntries(cases: CaseHistory[]): ProductionHistoryEntry[] {
  return cases.flatMap(({ cycle, events }) => events.map(({ actor, ...event }) => ({ ...event, cycle, actorName: actor?.name ?? null })));
}

const queueSelect = {
  ...orderIdentity,
  productionCases: { where: { closedAt: null }, select: caseIdentity, take: 1 },
} satisfies Prisma.OrderSelect;

type ProductionRow = Prisma.OrderGetPayload<{ select: typeof queueSelect }>;
type RecordAction = ProductionAction | "UPLOAD_RECEIPT";
const recordActions: readonly RecordAction[] = [
  "CREATE_CUT_ORDER", "CONFIRM_SUPPLIER_ORDER", "START_PULLING", "UPLOAD_RECEIPT",
  "CONFIRM_WAREHOUSE_RECEIPT", "START_CUTTING", "FINISH_CUTTING",
];

export interface ProductionQueueItem {
  orderId: number;
  orderCode: string;
  orderVersion: number;
  case: { caseId: string; cycle: number; caseVersion: number } | null;
  stage: ProductionStage;
  /** Role/stage capability only; commands still validate versions, inputs and evidence. */
  allowedActions: RecordAction[];
}

export interface ProductionDetail extends ProductionQueueItem {
  cutOrderText: string | null;
  requestedSlaText: string | null;
  /** Only visible on Sales' own order; no contact or financial data. */
  salesOrder: { customerName: string; originalSlaDeadline: string } | null;
  supplier: { id: string; name: string } | null;
  history: ProductionHistoryEntry[];
}

function productionWhere(actor: Actor): Prisma.OrderWhereInput {
  const decision = authorizeBusinessAction(actor, P.VIEW_QUEUE, queueContext);
  if (!decision.allowed || decision.scope.kind !== "production") {
    throw new AuthorizationError("Bạn không có quyền xem hồ sơ sản xuất.", "UNAUTHORIZED");
  }
  // A2 identity CHECK and B1 active-case uniqueness must exist before enabling routes.
  return compileProductionScopeWhere(actor, decision.scope) as Prisma.OrderWhereInput;
}

function projectQueueItem(actor: Actor, row: ProductionRow): ProductionQueueItem | null {
  const activeCase = row.productionCases[0];
  const record: ProductionRecordContext = {
    orderId: row.id,
    orderStatus: row.orderStatus,
    createdById: row.createdById,
    deliveryPersonId: row.deliveryPersonId,
    activeCase: (activeCase ?? null) as ProductionRecordContext["activeCase"],
  };
  const context = { kind: "record", record } as const;
  // Defense in depth for rows invalidated between relation reads. SQL scope is
  // already part of the predicate, not a post-pagination authorization filter.
  if (!authorizeBusinessAction(actor, P.VIEW_DETAIL, context).allowed) return null;
  return {
    orderId: row.id,
    orderCode: row.orderCode,
    orderVersion: row.version,
    case: activeCase ? { caseId: activeCase.id, cycle: activeCase.cycle, caseVersion: activeCase.version } : null,
    stage: record.activeCase?.stage ?? "AWAITING_CUT_ORDER",
    allowedActions: recordActions.filter((action) => authorizeBusinessAction(actor, P[action], context).allowed),
  };
}

export async function getProductionCapabilities() {
  const actor = await requireActor();
  return {
    canViewQueue: authorizeBusinessAction(actor, P.VIEW_QUEUE, queueContext).allowed,
    canViewSuppliers: authorizeBusinessAction(actor, P.VIEW_SUPPLIERS, catalogContext).allowed,
    canCreateSupplier: authorizeBusinessAction(actor, P.CREATE_SUPPLIER, catalogContext).allowed,
  };
}

export async function getProductionQueue(input: z.input<typeof queueInput> = {}) {
  const actor = await requireActor();
  const scope = productionWhere(actor);
  const page = queueInput.parse(input);
  const rows = await prisma.order.findMany({
    where: { AND: [scope, ...(page.beforeOrderId === undefined ? [] : [{ id: { lt: page.beforeOrderId } }])] },
    orderBy: { id: "desc" },
    take: page.limit + 1,
    select: queueSelect,
  });
  const items = rows.slice(0, page.limit).flatMap((row) => {
    const item = projectQueueItem(actor, row);
    return item ? [item] : [];
  });
  return { items, nextBeforeOrderId: rows.length > page.limit ? items.at(-1)?.orderId ?? null : null };
}

async function readDetail(actor: Actor, scope: Prisma.OrderWhereInput, key: { caseId: string } | { orderId: number }): Promise<ProductionDetail | null> {
  const caseMatch = "caseId" in key ? { id: key.caseId } : {};
  const activeWhere = { ...caseMatch, closedAt: null };
  const target = "caseId" in key ? { productionCases: { some: activeWhere } } : { id: key.orderId };
  const includeSalesOrder = actor.roleSlug === "sales";
  const includeSupplier = authorizeBusinessAction(actor, P.VIEW_SUPPLIERS, catalogContext).allowed;
  const row = await prisma.order.findFirst({
    where: { AND: [scope, target] },
    select: {
      ...orderIdentity,
      customerName: includeSalesOrder,
      slaDeadline: includeSalesOrder,
      productionCases: {
        where: activeWhere,
        take: 1,
        select: { ...caseIdentity, ...productionHistorySelect, cutOrderText: true, requestedSlaText: actor.roleSlug !== "warehouse", supplier: includeSupplier ? { select: supplierSelect } : false },
      },
    },
  });
  if (!row || ("caseId" in key && row.productionCases[0]?.id !== key.caseId)) return null;
  const item = projectQueueItem(actor, row);
  if (!item) return null;
  const active = row.productionCases[0];
  return {
    ...item,
    cutOrderText: active?.cutOrderText ?? null,
    requestedSlaText: actor.roleSlug === "warehouse" ? null : active?.requestedSlaText ?? null,
    salesOrder: includeSalesOrder && row.createdById === actor.id
      ? { customerName: row.customerName, originalSlaDeadline: row.slaDeadline.toISOString() }
      : null,
    supplier: includeSupplier && active?.supplier ? { id: active.supplier.id, name: active.supplier.name } : null,
    history: active ? historyEntries([active]) : [],
  };
}

export async function getProductionCaseDetail(caseId: unknown) {
  const actor = await requireActor();
  const scope = productionWhere(actor);
  const id = caseIdSchema.safeParse(caseId);
  return id.success ? readDetail(actor, scope, { caseId: id.data }) : null;
}

/** For embedding on already-authorized order pages, including uncased legacy NO_STOCK. */
export async function getProductionDetailForOrder(orderId: unknown) {
  const actor = await requireActor();
  const scope = productionWhere(actor);
  const id = orderIdSchema.safeParse(orderId);
  return id.success ? readDetail(actor, scope, { orderId: id.data }) : null;
}

/** Closed rounds belong to the order timeline, not the stage-scoped work queue. */
export async function getOrderProductionHistory(orderId: number): Promise<ProductionHistoryEntry[] | null> {
  const actor = await requireActor();
  const decision = authorizeBusinessAction(actor, P.VIEW_QUEUE, queueContext);
  if (!orderIdSchema.safeParse(orderId).success || !decision.allowed || decision.scope.kind !== "production" ||
      decision.scope.activeStages || decision.scope.grants.length === 0) return null;
  const row = await prisma.order.findFirst({
    where: { AND: [
      { id: orderId },
      buildOrderVisibilityWhere(actor, "detail") as Prisma.OrderWhereInput,
      compileProductionScopeWhere(actor, decision.scope, true) as Prisma.OrderWhereInput,
    ] },
    select: {
      ...orderIdentity,
      productionCases: { where: { cycle: { gt: 0 } }, orderBy: { cycle: "desc" }, select: productionHistorySelect },
    },
  });
  if (!row || !authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, row).allowed) return null;
  return historyEntries(row.productionCases);
}

/** Only a boolean for the existing order screen; not an alternate order reader. */
export async function canMarkProductionNoStock(orderId: unknown): Promise<boolean> {
  const actor = await requireActor();
  const id = orderIdSchema.safeParse(orderId);
  if (!id.success || (actor.roleSlug !== "coordinator" && actor.roleSlug !== "admin")) return false;
  const row = await prisma.order.findFirst({
    where: { AND: [
      buildOrderVisibilityWhere(actor, "detail") as Prisma.OrderWhereInput,
      { id: id.data, orderStatus: "CREATED", productionCases: { none: { closedAt: null } } },
    ] },
    select: { id: true, orderStatus: true, createdById: true, deliveryPersonId: true },
  });
  if (!row || !authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, row).allowed) return false;
  return authorizeBusinessAction(actor, P.MARK_NO_STOCK, {
    kind: "record", record: { ...row, orderId: row.id, activeCase: null },
  }).allowed;
}

export async function getProductionSuppliers(input: z.input<typeof supplierInput> = {}) {
  const actor = await requireActor();
  if (!authorizeBusinessAction(actor, P.VIEW_SUPPLIERS, catalogContext).allowed) {
    throw new AuthorizationError("Bạn không có quyền xem nhà cung cấp sản xuất.", "UNAUTHORIZED");
  }
  const page = supplierInput.parse(input);
  const rows = await prisma.productionSupplier.findMany({
    where: {
      ...(page.afterSupplierId ? { id: { gt: page.afterSupplierId } } : {}),
      ...(page.search ? { name: { contains: page.search, mode: "insensitive" } } : {}),
    },
    select: supplierSelect,
    orderBy: { id: "asc" },
    take: page.limit + 1,
  });
  const items = rows.slice(0, page.limit).map(({ id, name }) => ({ id, name }));
  return { items, nextAfterSupplierId: rows.length > page.limit ? items.at(-1)?.id ?? null : null };
}
