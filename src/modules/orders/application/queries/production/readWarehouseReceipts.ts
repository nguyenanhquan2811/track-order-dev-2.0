import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS, type ProductionRecordContext } from "@/lib/authorization/business-actions";
import { compileProductionScopeWhere } from "@/lib/authorization/scopes/production-scope.server";
import { requireActor } from "@/modules/authz";
import { buildOrderVisibilityWhere } from "@/modules/authz/policies/orderVisibility";
import type { ReceiptKind } from "../../commands/production/receipt/input";
import { listConsumedReceipts, type ConsumedReceiptRow } from "../../commands/production/receipt/repository";

const P = BUSINESS_ACTIONS.PRODUCTION;
const queueContext = { kind: "queue" } as const;
const orderIdSchema = z.number().int().positive().max(2_147_483_647);

export interface WarehouseReceiptPhotoView {
  evidenceId: string;
  kind: ReceiptKind;
  cycle: number;
  consumedAt: string;
  viewUrl: string | null;
}

async function signConsumedReceipts(rows: ConsumedReceiptRow[]): Promise<WarehouseReceiptPhotoView[]> {
  if (rows.length === 0) return [];
  // Load sharp-backed storage verification module only when consumed receipts exist.
  const { signReceiptViewUrls } = await import("../../../server/productionReceiptStorage");
  const urls = await signReceiptViewUrls(rows);
  return rows.map((row, index) => ({
    evidenceId: row.evidenceId,
    kind: row.kind,
    cycle: row.cycle,
    consumedAt: row.consumedAt.toISOString(),
    viewUrl: urls[index] ?? null,
  }));
}

/**
 * Returns confirmed (consumed) warehouse receipt photos for an order.
 * Full-detail production readers see all cycles including closed orders;
 * stage-scoped production roles see only the active case within their stages.
 */
export async function getOrderWarehouseReceipts(orderId: unknown): Promise<WarehouseReceiptPhotoView[]> {
  const actor = await requireActor();
  const parsed = orderIdSchema.safeParse(orderId);
  if (!parsed.success) return [];

  const decision = authorizeBusinessAction(actor, P.VIEW_QUEUE, queueContext);
  if (!decision.allowed || decision.scope.kind !== "production") return [];

  if (decision.scope.activeStages) {
    const row = await prisma.order.findFirst({
      where: { AND: [
        { id: parsed.data },
        compileProductionScopeWhere(actor, decision.scope) as Prisma.OrderWhereInput,
      ] },
      select: {
        id: true,
        orderStatus: true,
        createdById: true,
        deliveryPersonId: true,
        productionCases: {
          where: { closedAt: null },
          take: 1,
          select: { id: true, orderId: true, cycle: true, stage: true, closedAt: true },
        },
      },
    });
    const activeCase = row?.productionCases[0];
    if (!row || !activeCase) return [];
    const allowed = authorizeBusinessAction(actor, P.VIEW_DETAIL, {
      kind: "record",
      record: {
        orderId: row.id,
        orderStatus: row.orderStatus,
        createdById: row.createdById,
        deliveryPersonId: row.deliveryPersonId,
        activeCase: activeCase as ProductionRecordContext["activeCase"],
      },
    }).allowed;
    if (!allowed) return [];
    const rows = await listConsumedReceipts(prisma, row.id, { caseId: activeCase.id });
    return signConsumedReceipts(rows);
  }

  if (decision.scope.grants.length === 0) return [];
  const row = await prisma.order.findFirst({
    where: { AND: [
      { id: parsed.data },
      buildOrderVisibilityWhere(actor, "detail") as Prisma.OrderWhereInput,
      compileProductionScopeWhere(actor, decision.scope, true) as Prisma.OrderWhereInput,
    ] },
    select: {
      id: true,
      createdById: true,
      deliveryPersonId: true,
    },
  });
  if (!row || !authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, row).allowed) {
    return [];
  }
  const rows = await listConsumedReceipts(prisma, row.id);
  return signConsumedReceipts(rows);
}
