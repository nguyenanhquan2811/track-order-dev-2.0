import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn() }));

vi.mock("@/infrastructure/db", () => ({
  prisma: { trackingToken: { findUnique: mocks.findUnique } },
}));

import { TRACKING_SCOPES } from "../domain/scopes";
import { resolvePublicTrackingGrant } from "./resolvePublicTrackingGrant";

const rawToken = "a".repeat(43);

function token(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    orderId: 11,
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    scopes: [TRACKING_SCOPES.ORDER_STATUS, TRACKING_SCOPES.PAYMENT_VIEW],
    order: { orderStatus: "CREATED", deliveredAt: null, updatedAt: new Date() },
    ...overrides,
  };
}

describe("xác thực quyền của link theo dõi công khai", () => {
  beforeEach(() => mocks.findUnique.mockReset());

  it("từ chối token sai định dạng trước khi truy vấn cơ sở dữ liệu", async () => {
    await expect(resolvePublicTrackingGrant("khong-hop-le", TRACKING_SCOPES.PAYMENT_VIEW))
      .resolves.toMatchObject({ success: false, error: { status: 400 } });
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("từ chối link đã bị thu hồi hoặc thiếu scope", async () => {
    mocks.findUnique.mockResolvedValueOnce(token({ revokedAt: new Date() }));
    await expect(resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_VIEW))
      .resolves.toMatchObject({ success: false, error: { status: 404 } });

    mocks.findUnique.mockResolvedValueOnce(token({ scopes: [TRACKING_SCOPES.ORDER_STATUS] }));
    await expect(resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_VIEW))
      .resolves.toMatchObject({ success: false, error: { status: 404 } });
  });

  it("trả grant tối thiểu khi token còn hiệu lực và đúng scope", async () => {
    mocks.findUnique.mockResolvedValue(token());
    await expect(resolvePublicTrackingGrant(rawToken, TRACKING_SCOPES.PAYMENT_VIEW)).resolves.toMatchObject({
      success: true,
      data: {
        tokenId: 7,
        orderId: 11,
        scopes: expect.arrayContaining([TRACKING_SCOPES.PAYMENT_VIEW]),
      },
    });
  });
});
