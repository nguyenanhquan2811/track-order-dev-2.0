import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import { getProductionDashboard } from "../../../productionQueries";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), count: vi.fn(), findMany: vi.fn() }));
vi.mock("@/infrastructure/db", () => ({ prisma: { order: { count: mocks.count, findMany: mocks.findMany } } }));
vi.mock("@/modules/authz", () => ({
  requireActor: mocks.actor,
  AuthorizationError: class extends Error { constructor(message: string, readonly code: string) { super(message); } },
}));

const P = PERMISSIONS.PRODUCTION;
const warehouse = { id: 15, isActive: true, roleSlug: "warehouse", permissions: [P.VIEW, P.DASHBOARD_VIEW] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T17:30:00.000Z"));
  mocks.actor.mockResolvedValue(warehouse);
  mocks.count.mockResolvedValue(3);
});
afterEach(() => vi.useRealTimers());

describe("production dashboard overview, public adapter", () => {
  it("requires both production grants; an ordinary order dashboard grant does not qualify", async () => {
    for (const permissions of [[P.DASHBOARD_VIEW], [P.VIEW], [PERMISSIONS.ORDER.VIEW, PERMISSIONS.ORDER.VIEW_ENTIRE, P.VIEW]]) {
      mocks.actor.mockResolvedValueOnce({ ...warehouse, permissions });
      await expect(getProductionDashboard()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    }
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it.each([
    ["warehouse", '"stage":{"in":["PULLING","STOCK_READY"]}'],
    ["procurement", '"OR":[{"stage":"CUT_ORDER_CREATED","nextTrack":"PULLING"},{"stage":{"in":["PULLING","STOCK_READY"]}}]'],
  ])("uses current %s stage scope and the same Vietnam calendar interval for every aggregate", async (roleSlug, expectedStageClause) => {
    mocks.actor.mockResolvedValue({ ...warehouse, roleSlug });
    const result = await getProductionDashboard({ period: "month" });
    for (const [{ where }] of mocks.count.mock.calls) {
      const filter = JSON.stringify(where);
      expect(filter).toContain(expectedStageClause);
      expect(filter).toContain('"closedAt":null');
      expect(filter).toContain('"notIn":["DELIVERED","CANCELLED"]');
      expect(filter).toContain('"createdAt":{"gte":"2026-12-31T17:00:00.000Z","lt":"2027-01-31T17:00:00.000Z"}');
    }
    expect(result.matchedCount).toBe(3);
    expect(Object.keys(result).sort()).toEqual(["deliveryCounts", "matchedCount", "slaCounts", "stageCounts"]);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});
