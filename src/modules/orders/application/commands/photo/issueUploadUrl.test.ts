import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), order: vi.fn(), ticket: vi.fn() }));
vi.mock("@/modules/authz/server/guards", () => ({ requireActor: mocks.actor }));
vi.mock("@/modules/authz", () => ({
  requireActor: mocks.actor,
  hasPermission: (actor: { permissions: string[] }, permission: string) => actor.permissions.includes(permission),
}));
vi.mock("@/infrastructure/db", () => ({ prisma: { order: { findFirst: mocks.order } } }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseAdmin: { storage: { from: () => ({ createSignedUploadUrl: mocks.ticket }) } } }));
import { issueUploadUrlCommand } from "./issueUploadUrl";
const input = { orderId: 10, photoType: "AFTER_DELIVERY", fileName: "camera.jpg", mimeType: "image/jpeg", sizeBytes: 100,
  thumbnail: { mimeType: "image/jpeg", sizeBytes: 20 } };

describe("optional thumbnail upload tickets", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue({ id: 7, name: "Driver", roleId: 2, roleSlug: "delivery", isActive: true,
      permissions: [PERMISSIONS.ORDER.UPDATE_DELIVERY] });
    mocks.order.mockResolvedValue({ id: 10, createdById: 2, deliveryPersonId: 7, orderStatus: "DELIVERING",
      orderDelivery: "DELIVERY", paymentStatus: "CASH" });
    mocks.ticket.mockResolvedValueOnce({ data: { signedUrl: "https://storage.test/upload", token: "original-token" }, error: null });
  });
  it.each(["error", "exception"])("keeps the main ticket after a thumbnail %s", async mode => {
    if (mode === "error") mocks.ticket.mockResolvedValueOnce({ data: null, error: new Error("unavailable") });
    else mocks.ticket.mockRejectedValueOnce(new Error("network"));
    expect(await issueUploadUrlCommand(input)).toMatchObject({ success: true, data: { token: "original-token", thumbnail: undefined } });
    expect(mocks.ticket).toHaveBeenCalledTimes(2);
  });
  it("still refuses to issue tickets to an unassigned driver", async () => {
    mocks.order.mockResolvedValue({ id: 10, createdById: 2, deliveryPersonId: 8, orderStatus: "DELIVERING",
      orderDelivery: "DELIVERY", paymentStatus: "CASH" });
    expect(await issueUploadUrlCommand(input)).toMatchObject({ success: false });
    expect(mocks.ticket).not.toHaveBeenCalled();
  });
});
