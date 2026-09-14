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
  it("reuses a snapshot and restores dates after cache serialization", async () => {
    await getDashboardStats(actor, start, end);
    const result = await getDashboardStats(actor, start, end);
    expect(mocks.orders).toHaveBeenCalledOnce();
    expect(result.recentOrders[0].createdAt).toBeInstanceOf(Date);
  });
  it("does not share a personal snapshot with a different actor", async () => {
    await getDashboardStats(actor, start, end);
    await getDashboardStats({ ...actor, id: 8 }, start, end);
    expect(mocks.orders).toHaveBeenCalledTimes(2);
  });
  it("checks revoked permissions before reading a warm cache", async () => {
    await getDashboardStats(actor, start, end);
    await expect(getDashboardStats({ ...actor, permissions: [] }, start, end)).rejects.toThrow();
    expect(mocks.orders).toHaveBeenCalledOnce();
  });
  it("reads fresh data after a committed mutation invalidates the cache", async () => {
    await getDashboardStats(actor, start, end);
    invalidateDashboardCache();
    await getDashboardStats(actor, start, end);
    expect(mocks.orders).toHaveBeenCalledTimes(2);
  });
});
