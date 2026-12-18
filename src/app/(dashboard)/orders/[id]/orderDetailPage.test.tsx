import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrderDetailPage from "./page";

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./orderDetailContext.server", () => ({ loadOrderDetailContext: mocks.load }));
vi.mock("./OrderDetailRealtimeRefresh", () => ({ default: () => <div>Realtime</div> }));
vi.mock("./OrderDetailView", () => ({ OrderDetailView: () => <div>Detail view</div> }));
vi.mock("./OrderActionsWorkspace", () => ({
  OrderActionsWorkspace: ({ ctx }: { ctx: { defaultTaskSelection?: { taskId: string } } }) => (
    <div data-task={ctx.defaultTaskSelection?.taskId}>Actions view</div>
  ),
}));
vi.mock("./ProductionOnlyOrderDetailFrame", () => ({
  ProductionOnlyOrderDetailFrame: ({ ctx, showActions }: { ctx: { order: { orderCode: string } }; showActions: boolean }) => (
    <div>{showActions ? "Limited actions" : "Limited preview"} · {ctx.order.orderCode}</div>
  ),
}));
vi.mock("@/modules/tracking/client/GenerateTrackingLinkButton", () => ({ default: () => null }));
vi.mock("../production/ProductionFeedback", () => ({ ProductionFeedback: () => null }));

const detailContext = {
  found: true,
  access: "full",
  order: { id: 42, version: 3, orderCode: "BH42", orderStatus: "CREATED", statusLogs: [], slaDeadline: new Date() },
  returnTo: "/orders",
  productionPresentation: {},
  productionEvents: [],
  tasks: [{ id: "missing" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.load.mockResolvedValue(detailContext);
});

describe("order detail modes", () => {
  it("shows details without loading action data by default", async () => {
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Detail view");
    expect(html).not.toContain("Actions view");
    expect(html).toContain("Realtime");
    expect(html).toContain("<h1>BH42</h1>");
    expect(html).toContain("Xử lý đơn");
    expect(mocks.load).toHaveBeenCalledWith("42", {}, { includeActionData: false, actionPathname: "/orders/42" });
  });

  it("keeps the task context and label on full-detail action links", async () => {
    mocks.load.mockResolvedValue({
      found: true,
      access: "full",
      order: { id: 42, version: 3, orderCode: "BH42", orderStatus: "CREATED", statusLogs: [], slaDeadline: new Date() },
      returnTo: "/tasks?group=needs&q=BH42#order-42",
      fromDashboard: false,
      productionPresentation: {},
      productionEvents: [],
      tasks: [{ id: "missing" }],
    });

    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve({}),
    }));

    expect(html).toContain("Công việc của tôi");
    expect(html).toContain('href="/tasks?group=needs&amp;q=BH42#order-42"');
    expect(html).toContain("Xử lý đơn");
  });

  it("labels the canonical personal-work return URL as Công việc của tôi", async () => {
    mocks.load.mockResolvedValue({
      found: true,
      access: "full",
      order: { id: 42, version: 3, orderCode: "BH42", orderStatus: "CREATED", statusLogs: [], slaDeadline: new Date() },
      returnTo: "/?work=1&group=needs#order-42",
      fromDashboard: true,
      productionPresentation: {},
      productionEvents: [],
      tasks: [{ id: "missing" }],
    });

    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve({}),
    }));

    expect(html).toContain("Công việc của tôi");
    expect(html).toContain('href="/?work=1&amp;group=needs#order-42"');
  });

  it("opens a direct CTA on its requested task with the personal-work callback", async () => {
    const params = { view: "actions", task: "cutting_start", returnTo: "/?work=1&group=needs#order-42" };
    mocks.load.mockResolvedValue({
      ...detailContext,
      returnTo: params.returnTo,
      tasks: [{ id: "cutting_start" }],
      defaultTaskSelection: { kind: "selected", taskId: "cutting_start" },
    });
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve(params) }));
    expect(html).toContain('<div data-task="cutting_start">Actions view</div>');
    expect(html).toContain('<div hidden=""><div>Detail view</div></div>');
    expect(html).toContain("Realtime");
    expect(html).toContain("<h1>BH42</h1>");
    expect(html).toContain("Về chi tiết");
    expect(html).toContain("Công việc của tôi");
    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42" });
  });

  it("routes a production-scoped result to the limited preview/actions renderer", async () => {
    mocks.load.mockResolvedValue({
      found: true,
      access: "production-only",
      returnTo: "/tasks?group=needs#order-42",
      order: { id: 42, version: 3, orderCode: "BH42" },
      productionDetail: { orderId: 42, orderVersion: 3, orderCode: "BH42", allowedActions: [] },
      supplierCatalog: undefined,
    });
    const params = { view: "actions", caseId: "client-controlled" };

    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve(params),
    }));

    expect(html).toContain("Limited actions · BH42");
    expect(html).not.toContain("Realtime");
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42" });
  });

});
