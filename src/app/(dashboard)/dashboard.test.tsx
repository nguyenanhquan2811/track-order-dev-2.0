import { PassThrough } from "node:stream";
import type { AriaAttributes, ReactNode } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import type { DashboardWorkResult, MyWorkResult } from "@/modules/orders/queries";
import DashboardHomePage from "./page";
import styles from "./page.module.css";

const m = vi.hoisted(() => ({ actor: vi.fn(), work: vi.fn(), production: vi.fn(), stats: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: ReactNode } & AriaAttributes) =>
  <a href={href} aria-current={props["aria-current"]}>{children}</a> }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("DASHBOARD_NOT_FOUND"); }, redirect: (href: string) => { throw new Error(`REDIRECT:${href}`); } }));
vi.mock("@/modules/authz", () => ({ requireActor: m.actor, AuthorizationError: class AuthorizationError extends Error {} }));
vi.mock("@/modules/orders/queries", () => ({ getMyWork: m.work, getDashboardStats: m.stats }));
vi.mock("@/modules/orders/productionQueries", () => ({ getProductionDashboard: m.production }));
vi.mock("./DashboardDateFilter", () => ({ default: () => <div>Kỳ báo cáo</div> }));
vi.mock("./DashboardRealtimeRefresh", () => ({ default: () => null }));

const monitor: DashboardWorkResult = {
  counts: { needs: 0, waiting: 0, done: 0 }, slaCounts: { overdue: 0, "due-soon": 0, "outside-window": 0, unavailable: 0 },
  stageCounts: {}, matchedCount: 0, items: [], nextCursor: null,
};
const empty: MyWorkResult = { counts: monitor.counts, needsSla: null, stageCounts: {}, matchedCount: 0, items: [], nextCursor: null };
const orders = { id: 2, name: "Fixture", isActive: true, roleSlug: "coordinator", permissions: [PERMISSIONS.ORDER.VIEW] };
const production = { ...orders, roleSlug: "warehouse", permissions: [PERMISSIONS.PRODUCTION.VIEW, PERMISSIONS.PRODUCTION.DASHBOARD_VIEW] };
const full = { ...production, permissions: [...orders.permissions, ...production.permissions] };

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
async function render(params: Record<string, string | string[]> = {}) {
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

describe("Dashboard routes render and read only the requested screen", () => {
  it("keeps work selected by default when no work param is given", async () => {
    m.actor.mockResolvedValue(full);
    const html = await render({ period: "week", q: "BH", stage: "PULLING", cursor: "42" });
    expect(html).toContain(styles.dashboardViews);
    expect(html).toContain('aria-label="Màn hình Dashboard"');
    expect(html).toContain('aria-current="page">Công việc của tôi</a>');
    expect(html).toContain('id="my-work"');
    expect(html).toContain('href="/?work=0&amp;period=week">Tổng quan</a>');
    expect(html).not.toMatch(/Tổng quan vận hành|Báo cáo (đơn hàng|sản xuất)|Giám sát vận hành|\/monitoring|\bhidden=""/);
    expect(m.work).toHaveBeenCalledExactlyOnceWith({ group: "needs", stage: "PULLING", q: "BH", cursor: 42, sla: undefined });
    for (const read of [m.stats, m.production]) expect(read).not.toHaveBeenCalled();
  });

  it("renders overview when work=0 is explicitly requested, without personal filters", async () => {
    m.actor.mockResolvedValue(full);
    const html = await render({ work: "0", period: "custom", startDate: "2026-12-28", endDate: "2027-01-02", q: "BH", stage: "START", cursor: "42" });
    expect(html).toContain(styles.dashboardViews);
    expect(html).toContain('aria-label="Màn hình Dashboard"');
    expect(html).toContain('aria-current="page">Tổng quan</a>');
    expect(html).toContain('href="/?work=1&amp;period=custom&amp;startDate=2026-12-28&amp;endDate=2027-01-02"');
    expect(html).toContain("Tổng quan vận hành");
    expect(html).not.toMatch(/id="my-work"|Giám sát vận hành|\/monitoring|\bhidden=""|[?&](q|stage|cursor)=/);
    expect(html).toContain("/orders?startDate=2026-12-28&amp;endDate=2027-01-02&amp;status=CREATED");
    expect(m.stats).toHaveBeenCalledWith(expect.objectContaining({ id: orders.id }), new Date("2026-12-27T17:00:00Z"), new Date("2027-01-02T17:00:00Z"));
    for (const read of [m.work, m.production]) expect(read).not.toHaveBeenCalled();
  });

  it("renders work alone with exactly one personal read and keeps period, not personal filters, on the report link", async () => {
    m.actor.mockResolvedValue(full);
    const html = await render({ work: "1", period: "week", q: "BH", stage: "PULLING", cursor: "42" });
    expect(html).toContain('aria-current="page">Công việc của tôi</a>');
    expect(html).toContain('id="my-work"');
    expect(html).toContain('href="/?work=0&amp;period=week">Tổng quan</a>');
    expect(html).not.toMatch(/Tổng quan vận hành|Báo cáo (đơn hàng|sản xuất)|Giám sát vận hành|\/monitoring|\bhidden=""/);
    expect(m.work).toHaveBeenCalledExactlyOnceWith({ group: "needs", stage: "PULLING", q: "BH", cursor: 42, sla: undefined });
    for (const read of [m.stats, m.production]) expect(read).not.toHaveBeenCalled();
  });

  it("keeps the production-only report isolated from order metrics", async () => {
    m.actor.mockResolvedValue(production);
    m.work.mockResolvedValue({ ...empty, counts: { ...empty.counts, needs: 1 }, matchedCount: 1,
      items: [{ group: "needs", key: "order-1", orderId: 1, orderCode: "BH-PROD", stage: "PULLING", sla: "unavailable",
        responsibility: "department", targetTask: "stock", identity: { primary: { kind: "cutOrder", value: "LC-01" }, secondary: null } }] });
    const html = await render({ work: "0", period: "week", q: "BH", group: "needs", stage: "PULLING" });
    expect(m.stats).not.toHaveBeenCalled();
    expect(m.production).toHaveBeenCalledExactlyOnceWith({ period: "week" });
    expect(m.work).not.toHaveBeenCalled();
    expect(html).toContain("Tổng quan vận hành");
    expect(html).toContain("Báo cáo sản xuất");
    expect(html).not.toMatch(/LC-01|id="my-work"|\/orders\?|Thanh toán|slaDeadline|customerName|deliveryPersonId|\/monitoring/);
    const work = await render({ work: "1", q: "BH", stage: "PULLING", period: "week" });
    expect(work).toContain("Lệnh cắt: LC-01");
    expect(work).toContain("view=actions&amp;task=stock");
    expect(work).not.toContain("Báo cáo sản xuất");
    expect(m.production).toHaveBeenCalledTimes(1);
  });

  it.each([
    { ...orders, roleSlug: "delivery", permissions: [PERMISSIONS.ORDER.UPDATE_DELIVERY] },
    { ...production, permissions: [PERMISSIONS.PRODUCTION.VIEW] },
  ])("allows a work-only actor ($roleSlug) without reading or rendering either report", async actor => {
    m.actor.mockResolvedValue(actor);
    const defaultHtml = await render({ group: "waiting", cursor: "88" });
    expect(defaultHtml).toContain("Công việc của tôi");
    expect(m.work).toHaveBeenCalledExactlyOnceWith({ group: "waiting", stage: undefined, q: undefined, sla: undefined, cursor: 88 });
    for (const read of [m.stats, m.production]) expect(read).not.toHaveBeenCalled();
    m.work.mockClear();
    await expect(render({ work: "0" })).rejects.toThrow("DASHBOARD_NOT_FOUND");
    const html = await render({ work: "1", period: "month", group: "waiting", cursor: "88" });
    expect(html).toContain("Công việc của tôi");
    expect(html).not.toMatch(/Tổng quan|Kỳ báo cáo|Báo cáo (đơn hàng|sản xuất)|\/monitoring/);
    expect(m.work).toHaveBeenCalledExactlyOnceWith({ group: "waiting", stage: undefined, q: undefined, sla: undefined, cursor: 88 });
    for (const read of [m.stats, m.production]) expect(read).not.toHaveBeenCalled();
  });

  it("shows a work-only retry on work failure", async () => {
    m.work.mockRejectedValueOnce(new Error("private detail"));
    const error = await render({ work: "1", q: "x" });
    expect(error).toContain('href="/?work=1&amp;q=x#tasks-title">Thử lại');
    expect(error).not.toMatch(/private detail|Báo cáo đơn hàng|\/monitoring/);
    expect(m.stats).not.toHaveBeenCalled();
  });

  it("does not activate work from an ambiguous toggle and denies actors without any door", async () => {
    expect(await render({ work: ["1", "1"] })).not.toContain('id="my-work"');
    expect(m.work).not.toHaveBeenCalled();
    m.actor.mockResolvedValueOnce({ ...production, permissions: [] });
    await expect(render()).rejects.toThrow("DASHBOARD_NOT_FOUND");
  });
});
