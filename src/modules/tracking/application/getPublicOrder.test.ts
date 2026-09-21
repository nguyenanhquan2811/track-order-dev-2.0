import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRACKING_SCOPES } from "../domain/scopes";

const mocks = vi.hoisted(() => ({ grant: vi.fn(), find: vi.fn(), sign: vi.fn() }));
vi.mock("./resolvePublicTrackingGrant", () => ({ resolvePublicTrackingGrant: mocks.grant }));
vi.mock("@/infrastructure/db", () => ({ prisma: { trackingToken: { findUnique: mocks.find } } }));
vi.mock("@/modules/orders/server/photoUrls", () => ({ signPhotoPaths: mocks.sign }));
import { getPublicOrderByToken } from "./getPublicOrder";

const expiresAt = new Date("2099-01-01T00:00:00Z");
const photo = { id: 7, filePath: "orders/1/photo.jpg", thumbnailPath: "orders/1/photo.thumb.jpg" };

describe("public tracking photo projection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.grant.mockResolvedValue({ success: true, data: { scopes: [TRACKING_SCOPES.ORDER_STATUS], expiresAt } });
    mocks.find.mockImplementation(async ({ select }) => ({
      revokedAt: null,
      order: {
        orderCode: "BH12345", orderStatus: "DELIVERED", customerName: "Khách hàng",
        deliveryAddress: "Địa chỉ", deliveryPerson: { name: "Nhân viên" }, slaDeadline: null,
        ...(select.order.select.photos ? { photos: [photo] } : {}),
      },
    }));
    mocks.sign.mockResolvedValue({ success: true, data: [{ ...photo, filePath: "https://storage.test/photo.jpg" }] });
  });

  it("omits photo reads and signing for status-only grants without changing the public response", async () => {
    expect(await getPublicOrderByToken("test-token")).toMatchObject({ success: true, data: {
      orderCode: "BH12345", photos: [], deliveryAddress: null, deliveryPerson: null, expiresAt,
    } });
    expect(mocks.find.mock.calls[0][0].select.order.select.photos).toBe(false);
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  it("keeps photo type filters, ordering, delivery fields and the grant expiry for eligible viewers", async () => {
    mocks.grant.mockResolvedValue({ success: true, data: {
      scopes: [TRACKING_SCOPES.ORDER_STATUS, TRACKING_SCOPES.ORDER_PHOTOS, TRACKING_SCOPES.ORDER_DELIVERY], expiresAt,
    } });
    expect(await getPublicOrderByToken("test-token")).toMatchObject({ success: true, data: {
      photos: [{ id: 7, filePath: "https://storage.test/photo.jpg" }], deliveryAddress: "Địa chỉ", deliveryPerson: { name: "Nhân viên" },
    } });
    expect(mocks.find.mock.calls[0][0].select.order.select.photos).toEqual({
      where: { photoType: { in: ["AFTER_DELIVERY", "RECEIPT"] } },
      select: { id: true, filePath: true, thumbnailPath: true }, orderBy: { createdAt: "asc" },
    });
    expect(mocks.sign).toHaveBeenCalledWith([photo], expiresAt);
  });

  it("does not read the order after the grant is rejected", async () => {
    mocks.grant.mockResolvedValue({ success: false, error: { status: 404, message: "Đã thu hồi" } });
    expect(await getPublicOrderByToken("test-token")).toMatchObject({ success: false, error: { status: 404 } });
    expect(mocks.find).not.toHaveBeenCalled();
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  it("still rejects a token revoked between grant validation and the order read", async () => {
    mocks.find.mockResolvedValue({ revokedAt: new Date(), order: {} });
    expect(await getPublicOrderByToken("test-token")).toMatchObject({ success: false, error: { status: 404 } });
    expect(mocks.sign).not.toHaveBeenCalled();
  });
});
