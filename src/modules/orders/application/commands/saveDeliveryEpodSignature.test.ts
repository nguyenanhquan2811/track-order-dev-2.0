import { OrderDelivery, OrderStatus } from "@prisma/client";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  authorize: vi.fn(),
  lockOrder: vi.fn(),
  transaction: vi.fn(),
  tx: {
    deliveryEpod: { upsert: vi.fn() },
  },
}));

vi.mock("@/modules/authz", () => ({
  requireActor: mocks.requireActor,
}));
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({
  authorizeBusinessAction: mocks.authorize,
}));
vi.mock("./orderMutationConcurrency", () => ({
  lockOrderForMutation: mocks.lockOrder,
}));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/infrastructure/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { saveDeliveryEpodSignature } from "./saveDeliveryEpodSignature";

async function makeSignatureDataUrl() {
  const png = await sharp(
    Buffer.from('<svg width="100" height="100"><path d="M5 50 L95 50" stroke="black" stroke-width="8"/></svg>'),
  ).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

describe("saveDeliveryEpodSignature", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 7, name: "Tài xế A" });
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
    mocks.tx.deliveryEpod.upsert.mockResolvedValue({});
  });

  it("allows saving signature draft for SELF_PICKUP PREPARED order and defaults recipientName", async () => {
    mocks.lockOrder.mockResolvedValue({
      id: 15,
      orderCode: "BH00015",
      customerName: "Nguyễn Thị B",
      orderDelivery: OrderDelivery.SELF_PICKUP,
      orderStatus: OrderStatus.PREPARED,
      deliveryPersonId: 7,
    });

    const result = await saveDeliveryEpodSignature({
      orderId: 15,
      recipientType: "CUSTOMER",
      signatureDataUrl: await makeSignatureDataUrl(),
    });

    expect(result.success).toBe(true);
    expect(mocks.tx.deliveryEpod.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { orderId: 15 },
      create: expect.objectContaining({
        orderId: 15,
        orderCode: "BH00015",
        actorId: 7,
        recipientName: "Nguyễn Thị B",
        recipientType: "CUSTOMER",
        signaturePng: expect.any(Uint8Array),
      }),
    }));
  });

  it("allows saving signature draft for DELIVERY DELIVERING order", async () => {
    mocks.lockOrder.mockResolvedValue({
      id: 16,
      orderCode: "BH00016",
      customerName: "Trần Văn C",
      orderDelivery: OrderDelivery.DELIVERY,
      orderStatus: OrderStatus.DELIVERING,
      deliveryPersonId: 7,
    });

    const result = await saveDeliveryEpodSignature({
      orderId: 16,
      recipientName: "Người nhận thay",
      recipientType: "REPRESENTATIVE",
      signatureDataUrl: await makeSignatureDataUrl(),
    });

    expect(result.success).toBe(true);
    expect(mocks.tx.deliveryEpod.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { orderId: 16 },
      create: expect.objectContaining({
        recipientName: "Người nhận thay",
        recipientType: "REPRESENTATIVE",
      }),
    }));
  });

  it("rejects saving signature when SELF_PICKUP order is not PREPARED", async () => {
    mocks.lockOrder.mockResolvedValue({
      id: 17,
      orderCode: "BH00017",
      customerName: "Lê Văn D",
      orderDelivery: OrderDelivery.SELF_PICKUP,
      orderStatus: OrderStatus.PREPARING,
      deliveryPersonId: 7,
    });

    const result = await saveDeliveryEpodSignature({
      orderId: 17,
      recipientType: "CUSTOMER",
      signatureDataUrl: await makeSignatureDataUrl(),
    });

    expect(result.success).toBe(false);
    expect(mocks.tx.deliveryEpod.upsert).not.toHaveBeenCalled();
  });

  it("rejects saving signature when actor is not the assigned delivery person", async () => {
    mocks.lockOrder.mockResolvedValue({
      id: 18,
      orderCode: "BH00018",
      customerName: "Phạm Văn E",
      orderDelivery: OrderDelivery.SELF_PICKUP,
      orderStatus: OrderStatus.PREPARED,
      deliveryPersonId: 99,
    });

    const result = await saveDeliveryEpodSignature({
      orderId: 18,
      recipientType: "CUSTOMER",
      signatureDataUrl: await makeSignatureDataUrl(),
    });

    expect(result).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(mocks.tx.deliveryEpod.upsert).not.toHaveBeenCalled();
  });
});
