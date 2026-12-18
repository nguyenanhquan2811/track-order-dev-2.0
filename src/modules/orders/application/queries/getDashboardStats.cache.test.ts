import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/modules/authz/domain/actor";
const mocks = vi.hoisted(() => ({ raw: vi.fn(), orders: vi.fn(), cache: new Map<string, string>() }));
vi.mock("@/infrastructure/db", () => ({ prisma: { $queryRaw: mocks.raw, order: { findMany: mocks.orders } } }));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => Promise<unknown>) => async (...args: unknown[]) => {
    const key = JSON.stringify(args);
    if (!mocks.cache.has(key)) mocks.cache.set(key, JSON.stringify(await fn(...args)));
    return JSON.parse(mocks.cache.get(key)!);
  },
  revalidateTag: () => mocks.cache.clear(),
}));
import { getDashboardStats } from "./getDashboardStats";
import { invalidateDashboardCache } from "../../server/dashboardCache";
const actor: Actor = { id: 7, name: "Sales", phone: "", roleId: 2, roleSlug: "sales", permissions: ["order:view"], isActive: true };
const start = new Date("2026-09-14T00:00:00Z");
const end = new Date("2026-09-15T00:00:00Z");

describe("dashboard cache boundary", () => {
  beforeEach(() => {
    mocks.cache.clear(); mocks.raw.mockReset(); mocks.orders.mockReset();
    mocks.raw.mockResolvedValue([]);
    mocks.orders.mockResolvedValue([{ id: 1, createdAt: start }]);
  });
  it("reuses a permission-keyed snapshot and no longer loads latest orders", async () => {
    await getDashboardStats(actor, start, end);
    const result = await getDashboardStats(actor, start, end);
    expect(mocks.raw).toHaveBeenCalledTimes(2);
    expect(mocks.orders).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("recentOrders");
  });
  it("does not share a personal snapshot with a different actor", async () => {
    await getDashboardStats(actor, start, end);
    await getDashboardStats({ ...actor, id: 8 }, start, end);
    expect(mocks.raw).toHaveBeenCalledTimes(4);
    expect(mocks.orders).not.toHaveBeenCalled();
  });
  it("retains report aggregates and actor/date SQL predicates with latest orders removed", async () => {
    mocks.raw.mockResolvedValueOnce([{
      totalOrders: BigInt(3), deliveringOrders: BigInt(1), deliveredOrders: BigInt(1), pendingOrders: BigInt(0),
      slaViolatedOrders: BigInt(1), notHaveStockOrders: BigInt(1), paidOrders: BigInt(1), awaitApprovalPaymentOrders: BigInt(1),
      unpaidOrders: BigInt(2), deliveryOrdersCount: BigInt(2), selfPickupOrdersCount: BigInt(1), allPendingOrders: BigInt(8), allUnpaidOrders: BigInt(5),
    }]).mockResolvedValueOnce([
      { date: "2026-09-14", orderStatus: "DELIVERING", totalOrders: BigInt(1) },
      { date: "2026-09-14", orderStatus: "NO_STOCK", totalOrders: BigInt(1) },
      { date: "2026-09-15", orderStatus: "DELIVERED", totalOrders: BigInt(1) },
    ]);
    const result = await getDashboardStats(actor, start, end);
    expect(result).toMatchObject({
      totalOrders: 3, paidOrders: 1, unpaidOrders: 2, awaitApprovalPaymentOrders: 1,
      deliveryOrdersCount: 2, selfPickupOrdersCount: 1, allPendingOrders: 8, allUnpaidOrders: 5,
      statusDistribution: { DELIVERING: 1, NO_STOCK: 1, DELIVERED: 1 },
      dailyOrderStats: [{ date: "2026-09-14", totalOrders: 2 }, { date: "2026-09-15", totalOrders: 1 }],
    });
    for (const [sql] of mocks.raw.mock.calls) {
      expect(sql.sql).toContain('AND "createdById" = ?');
      expect(sql.values).toEqual(expect.arrayContaining([actor.id, start, end]));
    }
    expect(mocks.orders).not.toHaveBeenCalled();
  });
  it("checks revoked permissions before reading a warm cache", async () => {
    await getDashboardStats(actor, start, end);
    await expect(getDashboardStats({ ...actor, permissions: [] }, start, end)).rejects.toThrow();
    expect(mocks.raw).toHaveBeenCalledTimes(2);
    expect(mocks.orders).not.toHaveBeenCalled();
  });
  it("reads fresh data after a committed mutation invalidates the cache", async () => {
    await getDashboardStats(actor, start, end);
    invalidateDashboardCache();
    await getDashboardStats(actor, start, end);
    expect(mocks.raw).toHaveBeenCalledTimes(4);
    expect(mocks.orders).not.toHaveBeenCalled();
  });
});
