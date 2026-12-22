import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrderDetailPage from "./page";
import type { ReactNode } from "react";
import { loadOrderActionContext } from "./orderDetailActions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

// SSR Portal intentionally returns null; inline it only in this rendering fixture.
vi.mock("@/shared/components/Portal", () => ({ Portal: ({ children }: { children: ReactNode }) => <>{children}</> }));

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
  tasks: [{ id: "missing", label: "Ghi nhận thiếu hàng", riskLevel: "normal" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.load.mockResolvedValue(detailContext);
});

describe("order detail modes", () => {
  it("keeps pre-claim detail read-only even when an actions URL is opened", async () => {
    mocks.load.mockResolvedValue({ ...detailContext, actorId: 7, deliveryReadOnly: true, canClaimDelivery: true, tasks: [] });
    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve({ view: "actions", task: "start" }),
    }));
    expect(html).toContain("Detail view");
    expect(html).toContain("Nhận giao hàng");
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("Actions view");
    await expect(loadOrderActionContext(42, "/orders")).resolves.toBeNull();
  });
  it("shows details without loading action data by default", async () => {
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Detail view");
    expect(html).not.toContain("Actions view");
    expect(html).toContain("Realtime");
    expect(html).toContain("<h1>BH42</h1>");
    expect(html).toContain("Ghi nhận thiếu hàng");
    expect(html).toContain("task=missing");
    expect(mocks.load).toHaveBeenCalledWith("42", {}, { includeActionData: false, actionPathname: "/orders/42", includeWarehouseReceipts: true });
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
      tasks: [{ id: "missing", label: "Ghi nhận thiếu hàng", riskLevel: "normal" }],
    });

    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve({}),
    }));

    expect(html).toContain("Công việc của tôi");
    expect(html).toContain('href="/tasks?group=needs&amp;q=BH42#order-42"');
    expect(html).toContain("Ghi nhận thiếu hàng");
    expect(html).toContain("task=missing");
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
      tasks: [{ id: "missing", label: "Ghi nhận thiếu hàng", riskLevel: "normal" }],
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
    expect(html).toContain("Detail view");
    expect(html).toContain('role="dialog"');
    expect(html).toContain("Realtime");
    expect(html).toContain("<h1>BH42</h1>");
    expect(html).toContain("Công việc của tôi");
    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42", includeWarehouseReceipts: true });
  });

  it.each(["dispatch", "vehicle", "supplier", "finish"])("opens legacy task %s in the overlay on detail", async (task) => {
    const params = { view: "actions", task, returnTo: "/tasks?group=needs#order-42" };
    mocks.load.mockResolvedValue({ ...detailContext, returnTo: params.returnTo,
      tasks: [{ id: task, label: task, riskLevel: "normal" }], defaultTaskSelection: { kind: "selected", taskId: task } });
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve(params) }));
    expect(html).toContain("Detail view");
    expect(html).toContain('role="dialog"');
    expect(html).toContain(`data-task="${task}"`);
    expect(html).toContain("/tasks?group=needs#order-42");
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42", includeWarehouseReceipts: true });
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
    expect(html).toContain("Realtime");
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42", includeWarehouseReceipts: true });
  });

});
