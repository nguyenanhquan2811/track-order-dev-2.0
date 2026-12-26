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
vi.mock("@/modules/tracking/client/GenerateTrackingLinkButton", () => ({ default: () => null }));
vi.mock("../production/ProductionFeedback", () => ({ ProductionFeedback: () => null }));

const detailContext = {
  found: true,
  access: "full",
  order: { id: 42, version: 3, orderCode: "BH42", orderStatus: "CREATED", statusLogs: [], slaDeadline: new Date() },
  returnTo: "/orders",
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

  it("opens production task overlay when deliveryReadOnly is true and actor has a production task", async () => {
    const stockCtx = {
      ...detailContext,
      actorId: 8,
      deliveryReadOnly: true,
      tasks: [{ id: "stock", label: "Xác nhận đã có hàng", riskLevel: "normal" }],
      defaultTaskSelection: { kind: "selected", taskId: "stock" },
    };
    mocks.load.mockResolvedValue(stockCtx);
    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve({ view: "actions", task: "stock" }),
    }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('<div data-task="stock">Actions view</div>');
    await expect(loadOrderActionContext(42, "/orders")).resolves.toEqual(stockCtx);
  });
  it("shows details without loading action data by default", async () => {
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Detail view");
    expect(html).not.toContain("Actions view");
    expect(html).toContain("Realtime");
    expect(html).toContain("<h1>BH42</h1>");
    expect(html).toContain("Ghi nhận thiếu hàng");
    expect(html).toContain("task=missing");
    expect(mocks.load).toHaveBeenCalledWith("42", {}, { includeActionData: false, actionPathname: "/orders/42" });
  });

  it("keeps the task context and label on full-detail action links", async () => {
    mocks.load.mockResolvedValue({
      found: true,
      access: "full",
      order: { id: 42, version: 3, orderCode: "BH42", orderStatus: "CREATED", statusLogs: [], slaDeadline: new Date() },
      returnTo: "/tasks?group=needs&q=BH42#order-42",
      fromDashboard: false,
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
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42" });
  });

  it.each(["dispatch", "vehicle", "pulling", "finish"])("opens task %s in the overlay on detail", async (task) => {
    const params = { view: "actions", task, returnTo: "/tasks?group=needs#order-42" };
    mocks.load.mockResolvedValue({ ...detailContext, returnTo: params.returnTo,
      tasks: [{ id: task, label: task, riskLevel: "normal" }], defaultTaskSelection: { kind: "selected", taskId: task } });
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve(params) }));
    expect(html).toContain("Detail view");
    expect(html).toContain('role="dialog"');
    expect(html).toContain(`data-task="${task}"`);
    expect(html).toContain("/tasks?group=needs#order-42");
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42" });
  });

  it("omits cycle labels and duplicate status text from the hero subtitle", async () => {
    mocks.load.mockResolvedValue({
      ...detailContext,
      order: { ...detailContext.order, orderStatus: "NO_STOCK", customerName: "Test-2.0" },
      productionDetail: {
        stage: "AWAITING_CUT_ORDER",
        nextTrack: null,
        case: { caseId: "c1", cycle: 1, caseVersion: 0 },
      },
    });
    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve({}),
    }));
    expect(html).not.toContain("Đợt ");
    expect(html).toContain("Test-2.0 · Hạn ");
  });

  it("renders the floating complaints trigger next to tracking link on delivered root orders", async () => {
    mocks.load.mockResolvedValue({
      ...detailContext,
      canManageTracking: true,
      canViewComplaints: true,
      canCreateComplaint: true,
      order: {
        ...detailContext.order,
        orderStatus: "DELIVERED",
        parentOrderId: null,
        customerName: "Khách đã giao",
        complaints: [
          {
            id: 9,
            code: "KN1",
            sequence: 1,
            status: "INVESTIGATING",
            verdict: null,
            issueType: null,
            resolution: null,
            note: "Thiếu 1 cuộn",
            cancellationReason: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            replacementOrder: null,
            _count: { photos: 2 },
          },
        ],
      },
      tasks: [{ id: "create_complaint", label: "Tạo phiếu khiếu nại", riskLevel: "normal" }],
    });

    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve({}),
    }));

    expect(html).toContain("Khiếu nại (1)");
    expect(html).toContain("Tạo phiếu khiếu nại");
    expect(html).toContain("task=create_complaint");
  });

  it("hides the header complaints trigger on delivered root orders when there are no complaints", async () => {
    mocks.load.mockResolvedValue({
      ...detailContext,
      canManageTracking: true,
      canViewComplaints: true,
      canCreateComplaint: true,
      order: {
        ...detailContext.order,
        orderStatus: "DELIVERED",
        parentOrderId: null,
        customerName: "Khách đã giao",
        complaints: [],
      },
      tasks: [{ id: "create_complaint", label: "Tạo phiếu khiếu nại", riskLevel: "normal" }],
    });

    const html = renderToStaticMarkup(await OrderDetailPage({
      params: Promise.resolve({ id: "42" }),
      searchParams: Promise.resolve({}),
    }));

    expect(html).not.toContain("Khiếu nại (0)");
    expect(html).toContain("Tạo phiếu khiếu nại");
    expect(html).toContain("task=create_complaint");
  });

});
