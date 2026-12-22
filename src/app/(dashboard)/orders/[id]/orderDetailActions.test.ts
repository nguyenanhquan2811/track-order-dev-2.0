import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOrderActionContext } from "./orderDetailActions";

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./orderDetailContext.server", () => ({ loadOrderDetailContext: mocks.load }));

describe("loadOrderActionContext", () => {
  beforeEach(() => mocks.load.mockReset());

  it("loads full action context and preserves returnTo", async () => {
    const ctx = { found: true, access: "full", deliveryReadOnly: false };
    mocks.load.mockResolvedValueOnce(ctx);
    expect(await loadOrderActionContext(42, "/tasks?q=x#order-42")).toEqual(ctx);
    expect(mocks.load).toHaveBeenCalledWith(
      "42",
      { view: "actions", returnTo: "/tasks?q=x#order-42" },
      { includeActionData: true, actionPathname: "/orders/42" },
    );
  });

  it("returns null for not-found or read-only delivery context", async () => {
    mocks.load
      .mockResolvedValueOnce({ found: false })
      .mockResolvedValueOnce({ found: true, access: "full", deliveryReadOnly: true });
    expect(await loadOrderActionContext(42, "/orders")).toBeNull();
    expect(await loadOrderActionContext(42, "/orders")).toBeNull();
  });
});
