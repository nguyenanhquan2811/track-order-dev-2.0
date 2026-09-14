import "server-only";

import { unstable_cache } from "next/cache";
import { ORDER_DASHBOARD_CACHE_TAG } from "../../server/dashboardCache";

import { OrderStatus, Prisma } from "@prisma/client";
import { hasPermission, type Actor } from "@/modules/authz/domain/actor";
import { AUTHZ_PERMISSIONS } from "@/modules/authz/domain/permissions";
import { buildOrderVisibilityWhere } from "@/modules/authz/policies/orderVisibility";
import { prisma } from "@/infrastructure/db";
import { PERMISSIONS } from "@/permissions/registry";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

interface AggregateRow {
  totalOrders: bigint;
  deliveringOrders: bigint;
  deliveredOrders: bigint;
  pendingOrders: bigint;
  slaViolatedOrders: bigint;
  notHaveStockOrders: bigint;
  paidOrders: bigint;
  awaitApprovalPaymentOrders: bigint;
  unpaidOrders: bigint;
  deliveryOrdersCount: bigint;
  selfPickupOrdersCount: bigint;
  allPendingOrders: bigint;
  allUnpaidOrders: bigint;
}

interface DailyStatusRow {
  date: string;
  orderStatus: OrderStatus;
  totalOrders: bigint;
}

type StatusCounts = Record<OrderStatus, number>;

function emptyStatusCounts(): StatusCounts {
  return Object.fromEntries(
    Object.values(OrderStatus).map((status) => [status, 0]),
  ) as StatusCounts;
}

function rawVisibility(actor: Actor): Prisma.Sql {
  if (hasPermission(actor, AUTHZ_PERMISSIONS.ORDER.VIEW_ENTIRE) || hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)) return Prisma.empty;
  if (actor.roleSlug === "sales") return Prisma.sql`AND "createdById" = ${actor.id}`;
  if (actor.roleSlug === "delivery") {
    return Prisma.sql`AND ("deliveryPersonId" = ${actor.id} OR "deliveryPersonId" IS NULL)`;
  }
  return Prisma.sql`AND ("createdById" = ${actor.id} OR "deliveryPersonId" = ${actor.id})`;
}

export async function getDashboardStats(
  actor: Actor,
  startInclusive: Date,
  endExclusive: Date,
  recentLimit = 100,
) {
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.DASHBOARD.ORDER_METRICS_READ, undefined).allowed ||
      !authorizeBusinessAction(actor, BUSINESS_ACTIONS.DASHBOARD.RECENT_ORDERS_READ, undefined).allowed) {
    throw new Error("Bạn không có quyền xem dữ liệu dashboard.");
  }
  const stats = await readCachedDashboardStats(
    { ...actor, name: "", phone: "", permissions: [...actor.permissions].sort() },
    startInclusive.toISOString(), endExclusive.toISOString(), Math.max(1, Math.min(recentLimit, 100)),
  );
  return { ...stats, recentOrders: stats.recentOrders.map((order) => ({
    ...order, createdAt: new Date(order.createdAt),
  })) };
}

const readCachedDashboardStats = unstable_cache(async (
  actor: Actor, start: string, end: string, recentLimit: number,
) => {
  const startInclusive = new Date(start);
  const endExclusive = new Date(end);
  const scope = rawVisibility(actor);
  const now = new Date();
  const boundedLimit = Math.max(1, Math.min(recentLimit, 100));

  const [aggregateRows, recentOrders, dailyStatusRows] = await Promise.all([
    prisma.$queryRaw<AggregateRow[]>(Prisma.sql`
      SELECT
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive}) AS "totalOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "orderStatus" = 'DELIVERING') AS "deliveringOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "orderStatus" = 'DELIVERED') AS "deliveredOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "orderStatus" IN ('CREATED', 'PREPARING', 'PREPARED')) AS "pendingOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "slaDeadline" < ${now} AND "orderStatus" NOT IN ('DELIVERED', 'CANCELLED')) AS "slaViolatedOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "orderStatus" = 'NO_STOCK') AS "notHaveStockOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "paymentStatus" IN ('PAID', 'CASH')) AS "paidOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "paymentStatus" = 'AWAIT_APPROVAL') AS "awaitApprovalPaymentOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "paymentStatus" IN ('NOT_CONFIRMED', 'PAY_LATER', 'DEBT', 'AWAIT_APPROVAL')) AS "unpaidOrders",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "orderDelivery" = 'DELIVERY') AS "deliveryOrdersCount",
        COUNT(*) FILTER (WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive} AND "orderDelivery" = 'SELF_PICKUP') AS "selfPickupOrdersCount",
        COUNT(*) FILTER (WHERE "orderStatus" NOT IN ('CANCELLED', 'DELIVERED')) AS "allPendingOrders",
        COUNT(*) FILTER (WHERE "paymentStatus" IN ('NOT_CONFIRMED', 'PAY_LATER', 'DEBT', 'AWAIT_APPROVAL')) AS "allUnpaidOrders"
      FROM "orders"
      WHERE TRUE
      ${scope}
    `),
    prisma.order.findMany({
      where: {
        AND: [
          { createdAt: { gte: startInclusive, lt: endExclusive } },
          buildOrderVisibilityWhere(actor),
        ],
      },
      take: boundedLimit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        orderCode: true,
        customerName: true,
        orderStatus: true,
        createdAt: true,
        deliveryPerson: { select: { name: true } },
      },
    }),
    prisma.$queryRaw<DailyStatusRow[]>(Prisma.sql`
      SELECT
        TO_CHAR("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS "date",
        "orderStatus",
        COUNT(*) AS "totalOrders"
      FROM "orders"
      WHERE "createdAt" >= ${startInclusive} AND "createdAt" < ${endExclusive}
      ${scope}
      GROUP BY 1, 2
      ORDER BY 1 ASC
    `),
  ]);

  const row = aggregateRows[0];
  const number = (value: bigint | undefined) => value === undefined ? 0 : Number(value);
  const statusDistribution = emptyStatusCounts();
  const dailyStats = new Map<string, { date: string; totalOrders: number; statusCounts: StatusCounts }>();

  for (const item of dailyStatusRows) {
    const count = number(item.totalOrders);
    statusDistribution[item.orderStatus] += count;

    const day = dailyStats.get(item.date) ?? {
      date: item.date,
      totalOrders: 0,
      statusCounts: emptyStatusCounts(),
    };
    day.totalOrders += count;
    day.statusCounts[item.orderStatus] += count;
    dailyStats.set(item.date, day);
  }

  return {
    totalOrders: number(row?.totalOrders),
    deliveringOrders: number(row?.deliveringOrders),
    deliveredOrders: number(row?.deliveredOrders),
    pendingOrders: number(row?.pendingOrders),
    slaViolatedOrders: number(row?.slaViolatedOrders),
    notHaveStockOrders: number(row?.notHaveStockOrders),
    paidOrders: number(row?.paidOrders),
    awaitApprovalPaymentOrders: number(row?.awaitApprovalPaymentOrders),
    unpaidOrders: number(row?.unpaidOrders),
    deliveryOrdersCount: number(row?.deliveryOrdersCount),
    selfPickupOrdersCount: number(row?.selfPickupOrdersCount),
    allPendingOrders: number(row?.allPendingOrders),
    allUnpaidOrders: number(row?.allUnpaidOrders),
    statusDistribution,
    dailyOrderStats: [...dailyStats.values()],
    recentOrders: recentOrders.map((order) => ({ ...order, createdAt: order.createdAt.toISOString() })),
    hasMore: number(row?.totalOrders) > recentOrders.length,
  };
}, ["order-dashboard-v1"], { revalidate: 15, tags: [ORDER_DASHBOARD_CACHE_TAG] });
