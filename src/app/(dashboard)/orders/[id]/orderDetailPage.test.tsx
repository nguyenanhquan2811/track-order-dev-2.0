import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrderDetailPage from "./page";

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./orderDetailContext.server", () => ({ loadOrderDetailContext: mocks.load }));
vi.mock("./OrderDetailRealtimeRefresh", () => ({ default: () => <div>Realtime</div> }));
vi.mock("./OrderDetailView", () => ({ OrderDetailView: () => <div>Detail view</div> }));
vi.mock("./OrderActionsWorkspace", () => ({ OrderActionsWorkspace: () => <div>Actions view</div> }));
vi.mock("@/modules/tracking/client/GenerateTrackingLinkButton", () => ({ default: () => null }));
vi.mock("../production/ProductionFeedback", () => ({ ProductionFeedback: () => null }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.load.mockResolvedValue({
    found: true,
    order: { id: 42, version: 3, orderCode: "BH42", orderStatus: "CREATED", statusLogs: [], slaDeadline: new Date() },
    returnTo: "/orders",
    productionPresentation: {},
    productionEvents: [],
    tasks: [{ id: "missing" }],
  });
});

describe("order detail modes", () => {
  it("shows details without loading action data by default", async () => {
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Detail view");
    expect(html).not.toContain("Actions view");
    expect(html).toContain("Realtime");
    expect(html).toContain("<h1>BH42</h1>");
    expect(html).toContain('href="/orders/42?view=actions"');
    expect(mocks.load).toHaveBeenCalledWith("42", {}, { includeActionData: false, actionPathname: "/orders/42" });
  });

  it("shows actions instead of details and loads action data", async () => {
    const params = { view: "actions", task: "start", returnTo: "/?group=needs" };
    const html = renderToStaticMarkup(await OrderDetailPage({ params: Promise.resolve({ id: "42" }), searchParams: Promise.resolve(params) }));
    expect(html).toContain("Actions view");
    expect(html).not.toContain("Detail view");
    expect(html).toContain("Realtime");
    expect(html).toContain("<h1>BH42</h1>");
    expect(html).toContain("Về chi tiết");
    expect(mocks.load).toHaveBeenCalledWith("42", params, { includeActionData: true, actionPathname: "/orders/42" });
  });

});
