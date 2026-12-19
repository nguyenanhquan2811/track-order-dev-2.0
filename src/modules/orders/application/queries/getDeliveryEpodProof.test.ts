import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDeliveryEpodProofCommand } from "./getDeliveryEpodProof";

const mocks = vi.hoisted(() => ({ scoped: vi.fn(), authorize: vi.fn(), read: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/db", () => ({ prisma: { deliveryEpod: { findUnique: mocks.read } } }));
vi.mock("@/modules/authz", () => ({ requireActor: async () => ({ id: 7 }) }));
vi.mock("@/modules/orders/queries", () => ({ getOrderByIdScoped: mocks.scoped }));
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({ authorizeBusinessAction: mocks.authorize }));

describe("delivery proof access", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.scoped.mockResolvedValue({ success: true, data: { createdById: 1, deliveryPersonId: 7 } });
    mocks.authorize.mockReturnValue({ allowed: true });
  });

  it.each(["outside scope", "no detail access"])("never reads private bytes: %s", async (reason) => {
    if (reason === "outside scope") mocks.scoped.mockResolvedValue({ success: false });
    else mocks.authorize.mockReturnValue({ allowed: false });
    await expect(getDeliveryEpodProofCommand({ orderId: 8 })).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("returns only proof for the scoped order", async () => {
    const capturedAt = new Date("2026-01-01T00:00:00Z");
    mocks.read.mockResolvedValue({ capturedAt, signaturePng: new Uint8Array([1, 2, 3]) });
    await expect(getDeliveryEpodProofCommand({ orderId: 8 })).resolves.toMatchObject({
      success: true, data: { capturedAt: capturedAt.toISOString(), signaturePng: "AQID" },
    });
    expect(mocks.scoped).toHaveBeenCalledWith({ id: 7 }, 8);
    expect(mocks.read).toHaveBeenCalledWith(expect.objectContaining({ where: { orderId: 8 } }));
  });
});
