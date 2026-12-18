import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A, type ProductionStage } from "@/lib/authorization/business-actions";
import { compileProductionScopeWhere } from "@/lib/authorization/scopes/production-scope.server";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { isValidVietnamDate, vietnamDashboardDateRange } from "@/shared/utils/timezone";

const STAGES: readonly ProductionStage[] = [
  "AWAITING_CUT_ORDER", "CUT_ORDER_CREATED", "SUPPLIER_ORDERED", "PULLING", "WAREHOUSE_RECEIVED", "CUTTING", "CUT",
];
const DELIVERIES = ["DELIVERY", "SELF_PICKUP"] as const;
const date = z.string().refine(isValidVietnamDate);
const reportInput = z.object({
  period: z.enum(["today", "week", "month", "custom"]).optional(),
  startDate: date.optional(), endDate: date.optional(),
}).strict();
export type ProductionDashboardInput = z.input<typeof reportInput>;
export type ProductionDashboardResult = {
  matchedCount: number;
  stageCounts: Record<ProductionStage, number>;
  slaCounts: Record<"overdue" | "due-soon" | "outside-window", number>;
  deliveryCounts: Record<typeof DELIVERIES[number], number>;
};

function stageWhere(stage: ProductionStage): Prisma.OrderWhereInput {
  const hasCase = { productionCases: { some: { closedAt: null, cycle: { gt: 0 }, stage } } };
  return stage === "AWAITING_CUT_ORDER"
    ? { OR: [hasCase, { orderStatus: "NO_STOCK", productionCases: { none: { closedAt: null } } }] }
    : hasCase;
}

/** Aggregate-only projection: the order-dashboard grant cannot read this report. */
export async function getProductionDashboard(input: ProductionDashboardInput = {}): Promise<ProductionDashboardResult> {
  const actor = await requireActor();
  const decision = authorizeBusinessAction(actor, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" });
  if (!decision.allowed || decision.scope.kind !== "production") {
    throw new AuthorizationError("Bạn không có quyền xem tổng quan sản xuất.", "UNAUTHORIZED", actor);
  }
  const { period, startDate, endDate } = reportInput.parse(input);
  const now = new Date();
  const { startInclusive, endExclusive } = vietnamDashboardDateRange(period, startDate, endDate, now);
  const soon = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const scope = compileProductionScopeWhere(actor, decision.scope) as Prisma.OrderWhereInput;
  const base: Prisma.OrderWhereInput = { AND: [scope, {
    orderStatus: { notIn: ["DELIVERED", "CANCELLED"] }, createdAt: { gte: startInclusive, lt: endExclusive },
  }] };
  const count = (where?: Prisma.OrderWhereInput) => prisma.order.count({ where: where ? { AND: [base, where] } : base });
  const [matchedCount, stages, overdue, dueSoon, outsideWindow, deliveries] = await Promise.all([
    count(),
    Promise.all(STAGES.map(async (stage) => [stage, await count(stageWhere(stage))] as const)),
    count({ slaDeadline: { lt: now } }),
    count({ slaDeadline: { gte: now, lte: soon } }),
    count({ slaDeadline: { gt: soon } }),
    Promise.all(DELIVERIES.map(async (delivery) => [delivery, await count({ orderDelivery: delivery })] as const)),
  ]);
  return {
    matchedCount,
    stageCounts: Object.fromEntries(stages) as ProductionDashboardResult["stageCounts"],
    slaCounts: { overdue, "due-soon": dueSoon, "outside-window": outsideWindow },
    deliveryCounts: Object.fromEntries(deliveries) as ProductionDashboardResult["deliveryCounts"],
  };
}
