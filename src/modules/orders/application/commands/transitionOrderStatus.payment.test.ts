import { OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { PERMISSIONS as P } from "@/permissions/registry";

const mocks = vi.hoisted(() => {
  const tx = {
    deliveryPhoto: { findFirst: vi.fn(), findMany: vi.fn() },
    deliveryEpod: { create: vi.fn() },
    paymentIntent: { findFirst: vi.fn() },
    order: { updateMany: vi.fn() },
    orderProductionCase: { findFirst: vi.fn() },
    orderStatusLog: { create: vi.fn() },
    trackingToken: { updateMany: vi.fn() },
  };
  return {
    tx,
    transaction: vi.fn(),
    lockOrder: vi.fn(),
    requireActor: vi.fn(),
    createIntent: vi.fn(),
    closeIntent: vi.fn(),
    prepare: vi.fn(),
    deriveEvents: vi.fn(),
    publishOrder: vi.fn(),
    publishPayment: vi.fn(),
    revalidate: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/modules/authz", () => ({
  requireActor: mocks.requireActor,
  AuthorizationError: class AuthorizationError extends Error {
    constructor(public readonly code: string) {
      super(code);
    }
  },
}));

vi.mock("@/modules/notifications/events/orderEvents", () => ({ deriveOrderNotificationEvents: mocks.deriveEvents }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: mocks.prepare }));
vi.mock("./orderMutationConcurrency", async (importOriginal) => ({
  ...await importOriginal<typeof import("./orderMutationConcurrency")>(),
  lockOrderForMutation: mocks.lockOrder,
}));
vi.mock("./mutationSupport", () => ({ publishCommittedOrderMutation: mocks.publishOrder }));
vi.mock("@/modules/payments/application/intentLifecycle", () => ({
  closeActivePaymentIntent: mocks.closeIntent,
  createPaymentIntent: mocks.createIntent,
  PaymentConfigurationError: class PaymentConfigurationError extends Error {},
}));
vi.mock("@/modules/payments/publicRealtime", () => ({
  publishCommittedPublicPaymentSignal: mocks.publishPayment,
}));

import { transitionOrderStatusCommand } from "./transitionOrderStatus";
import { PaymentConfigurationError } from "@/modules/payments/application/intentLifecycle";

const order = {
  id: 10,
  orderCode: "BH12345",
  orderStatus: OrderStatus.CANCELLED,
  paymentStatus: PaymentStatus.AWAIT_APPROVAL,
  orderDelivery: OrderDelivery.DELIVERY,
  totalAmount: BigInt(500_000),
  version: 4,
  createdById: 2,
  deliveryPersonId: null,
  deliveredAt: null,
};

describe("transitionOrderStatusCommand", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 7, name: "Quản trị viên", isActive: true, roleSlug: "admin", permissions: [P.ORDER.CREATE, P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_INFOR, P.ORDER.UPDATE_DELIVERY, P.ORDER.VIEW_ENTIRE, P.ORDER.CANCEL, P.ORDER.REOPEN] });
    mocks.lockOrder.mockResolvedValue(order);
    mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
    mocks.tx.paymentIntent.findFirst.mockResolvedValue({ publicId: "intent-cu" });
    mocks.tx.orderProductionCase.findFirst.mockResolvedValue(null);
    mocks.createIntent.mockResolvedValue({ publicId: "intent-moi" });
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.orderStatusLog.create.mockResolvedValue({ id: 30 });
    mocks.deriveEvents.mockReturnValue([]);
    mocks.prepare.mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
  });

  it("tạo intent mới, đặt lại trạng thái và báo realtime cho topic cũ lẫn mới", async () => {
    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
      expectedOrderStatus: OrderStatus.CANCELLED,
    })).resolves.toEqual({
      success: true,
      message: "Cập nhật trạng thái đơn hàng thành công.",
      data: { version: 5 },
    });

    expect(mocks.createIntent).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        orderId: 10,
        amount: BigInt(500_000),
        eventType: "INTENT_REACTIVATED",
      }),
      { allowUnavailableForOrderCreation: true },
    );
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderStatus: OrderStatus.CREATED,
        paymentStatus: PaymentStatus.NOT_CONFIRMED,
      }),
    }));
    expect(mocks.publishPayment).toHaveBeenCalledTimes(2);
    expect(mocks.publishPayment).toHaveBeenCalledWith(expect.objectContaining({ publicPaymentId: "intent-cu" }));
    expect(mocks.publishPayment).toHaveBeenCalledWith(expect.objectContaining({ publicPaymentId: "intent-moi" }));
  });

  it.each(["stale", "invisible", "missing photo"])("rejects %s ePOD before delivery", async (reason) => {
    mocks.lockOrder.mockResolvedValue({ ...order, orderStatus: OrderStatus.DELIVERING, deliveryPersonId: 7 });
    mocks.tx.deliveryPhoto.findMany.mockResolvedValue(reason === "missing photo" ? [] : [{ photoType: "AFTER_DELIVERY" }]);
    mocks.tx.deliveryPhoto.findFirst.mockResolvedValue({ id: 92 });
    const png = await sharp({ create: { width: 120, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.004 } } }).png().toBuffer();
    const result = await transitionOrderStatusCommand({
      orderId: 10, toStatus: OrderStatus.DELIVERED, version: reason === "stale" ? 3 : 4,
      expectedOrderStatus: OrderStatus.DELIVERING,
      epod: { recipientName: "An", recipientType: "CUSTOMER", items: [{ name: "A", quantity: 1, unit: "hộp" }], signatureDataUrl: `data:image/png;base64,${png.toString("base64")}` },
    });
    expect(result.success).toBe(false);
    if (reason === "stale") expect(result).toMatchObject({ error: { code: "VERSION_CONFLICT" } });
    expect(mocks.tx.deliveryEpod.create).not.toHaveBeenCalled();
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a stale Prisma client before changing the order", async () => {
    mocks.lockOrder.mockResolvedValue({ ...order, orderStatus: OrderStatus.DELIVERING, deliveryPersonId: 7 });
    mocks.tx.deliveryPhoto.findMany.mockResolvedValue([{ photoType: "AFTER_DELIVERY" }]);
    mocks.transaction.mockImplementationOnce(async callback => callback({ ...mocks.tx, deliveryEpod: undefined }));
    const result = await transitionOrderStatusCommand({
      orderId: 10, toStatus: OrderStatus.DELIVERED, version: 4,
      epod: { recipientName: "An", recipientType: "CUSTOMER", signatureDataUrl: "data:image/png;base64,AA==" },
    });
    expect(result).toMatchObject({ success: false, error: { message: expect.stringContaining("chưa sẵn sàng lưu chữ ký") } });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it.each([true, false])("stores validated signature snapshot (legacy items: %s)", async (legacy) => {
    const items = legacy ? [{ name: "Mat hang", quantity: 2, unit: "thung" }] : undefined;
    mocks.lockOrder.mockResolvedValue({ ...order, orderStatus: OrderStatus.DELIVERING, paymentStatus: PaymentStatus.NOT_CONFIRMED, deliveryPersonId: 7 });
    mocks.tx.deliveryPhoto.findMany.mockResolvedValue([{ photoType: "AFTER_DELIVERY" }]);
    mocks.tx.deliveryPhoto.findFirst.mockResolvedValue({ id: 92 });
    const png = await sharp(Buffer.from('<svg width="100" height="100"><path d="M5 50 L95 50" stroke="black" stroke-width="8"/></svg>')).png().toBuffer();
    const result = await transitionOrderStatusCommand({ orderId: 10, toStatus: OrderStatus.DELIVERED, version: 4,
      epod: { recipientName: "Nguyen Van A", recipientType: "CUSTOMER", items, signatureDataUrl: `data:image/png;base64,${png.toString("base64")}` },
    });
    expect(result.success).toBe(true);
    expect(mocks.tx.deliveryEpod.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      orderId: 10, orderCode: "BH12345", actorId: 7, afterPhotoId: 92, recipientName: "Nguyen Van A",
      deliveredItems: items ?? [], signatureSize: expect.any(Number), signaturePng: expect.any(Uint8Array),
    }) }));
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ orderStatus: OrderStatus.DELIVERED }) }));
  });

  it("stores validated signature snapshot for SELF_PICKUP PREPARED -> DELIVERED", async () => {
    mocks.lockOrder.mockResolvedValue({
      ...order,
      orderDelivery: OrderDelivery.SELF_PICKUP,
      orderStatus: OrderStatus.PREPARED,
      paymentStatus: PaymentStatus.NOT_CONFIRMED,
      deliveryPersonId: 7,
    });
    mocks.tx.deliveryPhoto.findMany.mockResolvedValue([{ photoType: "AFTER_DELIVERY" }]);
    mocks.tx.deliveryPhoto.findFirst.mockResolvedValue({ id: 93 });
    const png = await sharp(Buffer.from('<svg width="100" height="100"><path d="M5 50 L95 50" stroke="black" stroke-width="8"/></svg>')).png().toBuffer();
    const result = await transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.DELIVERED,
      version: 4,
      epod: {
        recipientName: "Khach Tu Lay",
        recipientType: "CUSTOMER",
        signatureDataUrl: `data:image/png;base64,${png.toString("base64")}`,
      },
    });
    expect(result.success).toBe(true);
    expect(mocks.tx.deliveryEpod.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderId: 10,
        afterPhotoId: 93,
        recipientName: "Khach Tu Lay",
        signaturePng: expect.any(Uint8Array),
      }),
    }));
    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ orderStatus: OrderStatus.DELIVERED }),
    }));
  });

  it("vẫn mở lại đơn nhưng không tạo intent khi công tắc cho phép bỏ qua tài khoản", async () => {
    mocks.createIntent.mockResolvedValue(null);

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
      expectedOrderStatus: OrderStatus.CANCELLED,
    })).resolves.toEqual({
      success: true,
      message: "Cập nhật trạng thái đơn hàng thành công.",
      data: { version: 5 },
    });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderStatus: OrderStatus.CREATED,
        paymentStatus: PaymentStatus.NOT_CONFIRMED,
      }),
    }));
    expect(mocks.publishPayment).not.toHaveBeenCalled();
  });

  it("mở lại đơn chưa có số tiền mà không bắt buộc tạo payment intent", async () => {
    mocks.lockOrder.mockResolvedValue({ ...order, totalAmount: null });

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
      expectedOrderStatus: OrderStatus.CANCELLED,
    })).resolves.toEqual({
      success: true,
      message: "Cập nhật trạng thái đơn hàng thành công.",
      data: { version: 5 },
    });

    expect(mocks.tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderStatus: OrderStatus.CREATED,
        paymentStatus: PaymentStatus.NOT_CONFIRMED,
      }),
    }));
    expect(mocks.createIntent).not.toHaveBeenCalled();
    expect(mocks.tx.paymentIntent.findFirst).not.toHaveBeenCalled();
    expect(mocks.publishPayment).not.toHaveBeenCalled();
  });

  it("trả lỗi dữ liệu thay vì reject khi không tìm thấy đơn", async () => {
    mocks.lockOrder.mockResolvedValue(null);

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
    })).resolves.toEqual({
      success: false,
      error: {
        code: "ORDER_NOT_FOUND",
        message: "⚠ Không tìm thấy đơn hàng hoặc đơn hàng đã bị xoá.",
      },
    });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("trả version conflict trước mọi mutation thanh toán", async () => {
    mocks.tx.order.updateMany.mockResolvedValue({ count: 0 });

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
      expectedOrderStatus: OrderStatus.CANCELLED,
    })).resolves.toEqual({
      success: false,
      error: {
        code: "VERSION_CONFLICT",
        message: "Đơn vừa được cập nhật. Vui lòng tải lại trang.",
      },
    });
    expect(mocks.createIntent).not.toHaveBeenCalled();
    expect(mocks.publishOrder).not.toHaveBeenCalled();
  });

  it("chuyển lỗi cấu hình thanh toán thành failure có cấu trúc", async () => {
    mocks.createIntent.mockRejectedValue(new PaymentConfigurationError("missing account"));

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.CREATED,
      version: 4,
      expectedOrderStatus: OrderStatus.CANCELLED,
    })).resolves.toEqual({
      success: false,
      error: {
        code: "DEFAULT_BANK_ACCOUNT_REQUIRED",
        message: "Chưa cấu hình tài khoản ngân hàng mặc định đang hoạt động. Vui lòng liên hệ quản trị viên.",
      },
    });
    expect(mocks.publishOrder).not.toHaveBeenCalled();
  });

  it("trả INVALID_INPUT và không mở transaction khi payload sai", async () => {
    await expect(transitionOrderStatusCommand({ orderId: "10" })).resolves.toEqual({
      success: false,
      error: {
        code: "INVALID_INPUT",
        message: "Thông tin chuyển trạng thái chưa hợp lệ. Vui lòng tải lại trang và thử lại.",
      },
    });
    expect(mocks.requireActor).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("cho phép chuyển sang Đã soạn khi chưa có thông tin giao hàng", async () => {
    mocks.lockOrder.mockResolvedValue({
      ...order,
      orderStatus: OrderStatus.PREPARING,
      deliveryAddress: null,
      vehicleInfo: null,
      deliveryPersonId: null,
    });

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.PREPARED,
      version: 4,
      expectedOrderStatus: OrderStatus.PREPARING,
    })).resolves.toMatchObject({
      success: true,
      data: { version: 5 },
    });

    expect(mocks.tx.order.updateMany).toHaveBeenCalled();
    expect(mocks.tx.deliveryPhoto.findFirst).not.toHaveBeenCalled();
  });

  it("chặn tài xế hủy đơn được giao trước mọi mutation", async () => {
    mocks.requireActor.mockResolvedValue({ id: 7, name: "Tài xế", isActive: true, roleSlug: "delivery", permissions: [P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_DELIVERY] });
    mocks.lockOrder.mockResolvedValue({ ...order, orderStatus: OrderStatus.DELIVERING, deliveryPersonId: 7 });
    await expect(transitionOrderStatusCommand({ orderId: 10, version: 4, toStatus: OrderStatus.CANCELLED }))
      .resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    expect(mocks.tx.orderStatusLog.create).not.toHaveBeenCalled();
    expect(mocks.closeIntent).not.toHaveBeenCalled();
  });

  it("chặn người có quyền xem toàn cảnh mở lại nếu không có quyền thao tác", async () => {
    mocks.requireActor.mockResolvedValue({ id: 7, name: "Kế toán", isActive: true, roleSlug: "accountant", permissions: [P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW_DETAIL] });
    await expect(transitionOrderStatusCommand({ orderId: 10, version: 4, toStatus: OrderStatus.CREATED }))
      .resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    expect(mocks.createIntent).not.toHaveBeenCalled();
  });

  it("không cho hủy đơn đã giao kể cả khi có quyền hủy", async () => {
    mocks.lockOrder.mockResolvedValue({ ...order, orderStatus: OrderStatus.DELIVERED });
    await expect(transitionOrderStatusCommand({ orderId: 10, version: 4, toStatus: OrderStatus.CANCELLED }))
      .resolves.toMatchObject({ success: false, error: { code: "INVALID_STATUS_TRANSITION" } });
    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("chặn chuyển sang Đang giao khi thiếu thông tin giao hàng", async () => {
    mocks.lockOrder.mockResolvedValue({
      ...order,
      orderStatus: OrderStatus.PREPARED,
      deliveryAddress: null,
      vehicleInfo: "51A-12345 / xe tải",
      deliveryPersonId: 7,
    });

    await expect(transitionOrderStatusCommand({
      orderId: 10,
      toStatus: OrderStatus.DELIVERING,
      version: 4,
      expectedOrderStatus: OrderStatus.PREPARED,
    })).resolves.toEqual({
      success: false,
      error: {
        code: "INVALID_STATUS_TRANSITION",
        message: "Thiếu địa chỉ giao hàng.",
      },
    });

    expect(mocks.tx.order.updateMany).not.toHaveBeenCalled();
    expect(mocks.tx.deliveryPhoto.findFirst).not.toHaveBeenCalled();
  });
});
