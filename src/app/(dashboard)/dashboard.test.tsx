import { PassThrough } from "node:stream";
import type { ReactNode } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import type { DashboardWorkResult } from "@/modules/orders/queries";
import DashboardHomePage from "./page";
import styles from "./page.module.css";

const m = vi.hoisted(() => ({ actor: vi.fn(), work: vi.fn(), production: vi.fn(), stats: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("DASHBOARD_NOT_FOUND"); } }));
vi.mock("@/modules/authz", () => ({ requireActor: m.actor }));
vi.mock("@/modules/orders/queries", () => ({ getDashboardWork: m.work, getDashboardStats: m.stats }));
vi.mock("@/modules/orders/productionQueries", () => ({ getProductionDashboard: m.production }));
vi.mock("./DashboardDateFilter", () => ({ default: () => <div>Kỳ báo cáo</div> }));
vi.mock("./DashboardRealtimeRefresh", () => ({ default: () => null }));

const empty: DashboardWorkResult = {
  counts: { needs: 0, waiting: 0, done: 0 }, slaCounts: { overdue: 0, "due-soon": 0, "outside-window": 0, unavailable: 0 },
  stageCounts: {}, matchedCount: 0, items: [], nextCursor: null,
};
const caseId = `c${"1".repeat(24)}`;
const orders = { id: 2, name: "Fixture", isActive: true, roleSlug: "coordinator", permissions: [PERMISSIONS.ORDER.VIEW] };
const production = { ...orders, roleSlug: "warehouse", permissions: [PERMISSIONS.PRODUCTION.VIEW, PERMISSIONS.PRODUCTION.DASHBOARD_VIEW] };

function markup(node: ReactNode) {
  return new Promise<string>((resolve, reject) => {
    const output = new PassThrough();
    output.setEncoding("utf8");
    let html = "";
    output.on("data", (data) => { html += data; });
    output.on("end", () => resolve(html));
    output.on("error", reject);
    const stream = renderToPipeableStream(node, { onAllReady: () => stream.pipe(output), onError: reject });
  });
}
async function render(params: Record<string, string> = {}) {
  return markup(await DashboardHomePage({ searchParams: Promise.resolve(params) }));
}

beforeEach(() => {
  vi.resetAllMocks();
  m.actor.mockResolvedValue(orders);
  m.work.mockResolvedValue(empty);
  m.production.mockResolvedValue({ matchedCount: 1, stageCounts: { PULLING: 1 }, slaCounts: { overdue: 0 }, deliveryCounts: { DELIVERY: 1, SELF_PICKUP: 0 } });
  m.stats.mockResolvedValue({
    totalOrders: 0, slaViolatedOrders: 0, notHaveStockOrders: 0, paidOrders: 0, awaitApprovalPaymentOrders: 0,
    unpaidOrders: 0, deliveryOrdersCount: 0, selfPickupOrdersCount: 0, allPendingOrders: 0, allUnpaidOrders: 0,
    statusDistribution: { CREATED: 0, NO_STOCK: 0, PREPARING: 0, PREPARED: 0, DELIVERING: 0, DELIVERED: 0, CANCELLED: 0 }, dailyOrderStats: [],
  });
});

describe("operations overview and monitoring on /", () => {
  it("shows monitoring by default and keeps the overview hidden while preserving drill-down", async () => {
    const html = await render({ period: "custom", startDate: "2026-12-28", endDate: "2027-01-02", q: "BH", stage: "START", cursor: "42" });
    expect(html).toContain(styles.dashboardViews);
    expect(html).toContain('aria-label="Chọn nội dung vận hành"');
    expect(html).toContain('aria-pressed="true">Giám sát vận hành</button>');
    expect(html).toContain('aria-pressed="false">Tổng quan vận hành</button>');
    expect(html).toContain('<div hidden="">');
    expect(html).toContain("Tổng quan vận hành");
    expect(html).toContain("Giám sát vận hành");
    expect(html).not.toContain("Đơn mới nhất");
    expect(html).toContain("/orders?startDate=2026-12-28&amp;endDate=2027-01-02&amp;status=CREATED");
    expect(m.stats).toHaveBeenCalledWith(orders, new Date("2026-12-27T17:00:00Z"), new Date("2027-01-02T17:00:00Z"));
    expect(m.work).toHaveBeenCalledWith({ group: "needs", stage: "START", q: "BH", sla: undefined, cursor: 42 });
    expect(m.production).not.toHaveBeenCalled();
  });

  it("only calls the scoped aggregate for production-only actors and opens the exact case", async () => {
    m.actor.mockResolvedValue(production);
    m.work.mockResolvedValue({ ...empty, counts: { ...empty.counts, needs: 1 }, matchedCount: 1,
      items: [{ key: "order-1", orderId: 1, orderCode: "BH-PROD", stage: "PULLING", sla: "due-soon", caseId }] });
    const html = await render({ period: "week", q: "BH", group: "needs", stage: "PULLING" });
    expect(m.stats).not.toHaveBeenCalled();
    expect(m.production).toHaveBeenCalledWith({ period: "week" });
    expect(html).toContain("Tổng quan vận hành");
    expect(html).toContain("Giám sát vận hành");
    expect(html).toContain(`/orders/production/${caseId}?returnTo=${encodeURIComponent("/?period=week&group=needs&q=BH&stage=PULLING")}`);
    expect(html).not.toMatch(/\/orders\?|Thanh toán|slaDeadline|customerName|deliveryPersonId/);
  });

  it("links order work to true action tasks with scope-independent return filters", async () => {
    m.work.mockResolvedValue({ ...empty, matchedCount: 6,
      items: (["CREATED", "AWAITING_CUT_ORDER", "DISPATCH", "START", "FINISH", "PICKUP"] as const).map((stage, i) => ({
        key: `order-${i + 1}`, orderId: i + 1, orderCode: `BH-${i + 1}`, stage, sla: "overdue",
      })) });
    const html = await render({ period: "month", sla: "overdue", cursor: "88" });
    const returnTo = encodeURIComponent("/?period=month&group=needs&sla=overdue&cursor=88");
    for (const [index, task] of ["missing", "cut", "dispatch", "start", "finish", "pickup"].entries()) {
      expect(html).toContain(`/orders/${index + 1}?returnTo=${returnTo}&amp;view=actions&amp;task=${task}`);
    }
  });

  it("does not render a write CTA for waiting, distinguishes load errors, and refuses both missing doors", async () => {
    m.work.mockResolvedValueOnce({ ...empty, matchedCount: 1, items: [{ key: "order-1", orderId: 1, orderCode: "ONLY-WAITING", stage: "FINISH", sla: "overdue" }] });
    const waiting = await render({ group: "waiting" });
    expect(waiting).toContain("ONLY-WAITING");
    expect(waiting).not.toContain("/orders/1?returnTo=");
    m.work.mockRejectedValueOnce(new Error("private detail"));
    const error = await render({ q: "x" });
    expect(error).toContain("Thử lại");
    expect(error).not.toContain("private detail");
    m.actor.mockResolvedValueOnce({ ...production, permissions: [PERMISSIONS.PRODUCTION.VIEW] });
    await expect(render()).rejects.toThrow("DASHBOARD_NOT_FOUND");
  });
});
