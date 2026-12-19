import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadProductionOnlyActionContext } from "./orderDetailActions";
const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./orderDetailContext.server", () => ({ loadOrderDetailContext: mocks.load }));

describe("production-only fresh action context", () => {
  beforeEach(() => mocks.load.mockReset());
  it("rechecks the exact task and preserves the return URL each time", async () => {
    const ctx = { found: true, access: "production-only", actionTaskSelection: { kind: "selected", action: "START_PULLING" } };
    mocks.load.mockResolvedValueOnce(ctx).mockResolvedValueOnce({ ...ctx, actionTaskSelection: { kind: "unavailable", requestedTask: "pulling" } });
    expect(await loadProductionOnlyActionContext(42, "/tasks?q=x#order-42", "pulling")).toEqual(ctx);
    expect(await loadProductionOnlyActionContext(42, "/tasks?q=x#order-42", "pulling")).toMatchObject({ actionTaskSelection: { kind: "unavailable" } });
    expect(mocks.load).toHaveBeenCalledWith("42", { view: "actions", task: "pulling", returnTo: "/tasks?q=x#order-42" }, { includeActionData: true, actionPathname: "/orders/42" });
  });
  it("does not hand a full or inaccessible context to the limited renderer", async () => {
    mocks.load.mockResolvedValueOnce({ found: false }).mockResolvedValueOnce({ found: true, access: "full" });
    expect(await loadProductionOnlyActionContext(42, "/orders", "stock")).toBeNull();
    expect(await loadProductionOnlyActionContext(42, "/orders", "stock")).toBeNull();
  });
});
