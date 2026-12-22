import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS, type ProductionRecordContext } from "@/lib/authorization/business-actions";
import { compileProductionScopeWhere } from "@/lib/authorization/scopes/production-scope.server";
import { AuthorizationError, requireActor, type Actor } from "@/modules/authz";
import { buildOrderVisibilityWhere } from "@/modules/authz/policies/orderVisibility";
import type { ProductionAction, ProductionStage, ProductionTrack } from "../../../domain/productionStateMachine";

const P = BUSINESS_ACTIONS.PRODUCTION;
const queueContext = { kind: "queue" } as const;
const orderIdSchema = z.number().int().positive().max(2_147_483_647);

const caseIdentity = { id: true, orderId: true, cycle: true, version: true, stage: true, nextTrack: true, closedAt: true } as const;
const orderIdentity = { id: true, orderCode: true, version: true, orderStatus: true, createdById: true, deliveryPersonId: true } as const;

const detailSelect = {
  ...orderIdentity,
  customerName: true,
  slaDeadline: true,
  productionCases: {
    where: { closedAt: null },
    take: 1,
    select: { ...caseIdentity, cutOrderText: true, requestedSlaText: true },
  },
} satisfies Prisma.OrderSelect;

type ProductionRow = Prisma.OrderGetPayload<{ select: typeof detailSelect }>;
type RecordAction = ProductionAction | "UPLOAD_RECEIPT";
const recordActions: readonly RecordAction[] = [
  "CREATE_CUT_ORDER",
  "START_CUTTING",
  "FINISH_CUTTING",
  "START_PULLING",
  "UPLOAD_RECEIPT",
  "CONFIRM_WAREHOUSE_RECEIPT",
  "SWITCH_TRACK",
];

export interface ProductionDetail {
  orderId: number;
  orderCode: string;
  orderVersion: number;
  case: { caseId: string; cycle: number; caseVersion: number } | null;
  stage: ProductionStage;
  nextTrack: ProductionTrack | null;
  /** Role/stage capability only; commands still validate versions, inputs and evidence. */
  allowedActions: RecordAction[];
  cutOrderText: string | null;
  requestedSlaText: string | null;
}

function productionWhere(actor: Actor): Prisma.OrderWhereInput {
  const decision = authorizeBusinessAction(actor, P.VIEW_QUEUE, queueContext);
  if (!decision.allowed || decision.scope.kind !== "production") {
    throw new AuthorizationError("Bạn không có quyền xem hồ sơ sản xuất.", "UNAUTHORIZED");
  }
  return compileProductionScopeWhere(actor, decision.scope) as Prisma.OrderWhereInput;
}

function projectDetail(actor: Actor, row: ProductionRow): ProductionDetail | null {
  const activeCase = row.productionCases[0];
  const record: ProductionRecordContext = {
    orderId: row.id,
    orderStatus: row.orderStatus,
    createdById: row.createdById,
    deliveryPersonId: row.deliveryPersonId,
    activeCase: activeCase
      ? {
          id: activeCase.id,
          orderId: activeCase.orderId,
          cycle: activeCase.cycle,
          stage: activeCase.stage as ProductionStage,
          nextTrack: (activeCase.nextTrack as ProductionTrack | null) ?? null,
          closedAt: null,
        }
      : null,
  };
  const context = { kind: "record", record } as const;
  if (!authorizeBusinessAction(actor, P.VIEW_DETAIL, context).allowed) return null;
  return {
    orderId: row.id,
    orderCode: row.orderCode,
    orderVersion: row.version,
    case: activeCase ? { caseId: activeCase.id, cycle: activeCase.cycle, caseVersion: activeCase.version } : null,
    stage: record.activeCase?.stage ?? "AWAITING_CUT_ORDER",
    nextTrack: record.activeCase?.nextTrack ?? null,
    allowedActions: recordActions.filter((action) => authorizeBusinessAction(actor, P[action], context).allowed),
    cutOrderText: activeCase?.cutOrderText ?? null,
    requestedSlaText: activeCase?.requestedSlaText ?? null,
  };
}

export async function getProductionCapabilities() {
  const actor = await requireActor();
  return {
    canViewQueue: authorizeBusinessAction(actor, P.VIEW_QUEUE, queueContext).allowed,
  };
}

/** For embedding on already-authorized order pages, including uncased legacy NO_STOCK. */
export async function getProductionDetailForOrder(orderId: unknown): Promise<ProductionDetail | null> {
  const actor = await requireActor();
  const id = orderIdSchema.safeParse(orderId);
  if (!id.success) return null;
  const scope = productionWhere(actor);
  const row = await prisma.order.findFirst({
    where: { AND: [scope, { id: id.data }] },
    select: detailSelect,
  });
  return row ? projectDetail(actor, row) : null;
}

/** Only a boolean for the existing order screen; not an alternate order reader. */
export async function canMarkProductionNoStock(orderId: unknown): Promise<boolean> {
  const actor = await requireActor();
  const id = orderIdSchema.safeParse(orderId);
  if (!id.success || (actor.roleSlug !== "coordinator" && actor.roleSlug !== "admin")) return false;
  const row = await prisma.order.findFirst({
    where: {
      AND: [
        buildOrderVisibilityWhere(actor, "detail") as Prisma.OrderWhereInput,
        { id: id.data, orderStatus: "CREATED", productionCases: { none: { closedAt: null } } },
      ],
    },
    select: { id: true, orderStatus: true, createdById: true, deliveryPersonId: true },
  });
  if (!row || !authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, row).allowed) return false;
  return authorizeBusinessAction(actor, P.MARK_NO_STOCK, {
    kind: "record", record: { ...row, orderId: row.id, activeCase: null },
  }).allowed;
}
