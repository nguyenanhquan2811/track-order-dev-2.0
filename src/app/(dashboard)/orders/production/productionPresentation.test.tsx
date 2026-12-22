import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrderDelivery, OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { resolveOrderActionTasks } from "@/modules/orders/domain/orderDetailActions";
import { STATUS_LABELS } from "@/modules/orders/transitions";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import { formatDateTime } from "@/shared/utils/dateTime";
import { OrderDetailTaskMenu } from "../[id]/OrderDetailTaskMenu";

const timestamp = new Date("2026-08-01T08:00:00.000Z");
const log = (
  id: number,
  fromStatus: OrderStatus | null,
  toStatus: OrderStatus,
  overrides: Partial<{
    typeNotification: TypeNotification | null;
    note: string | null;
    createdAt: Date;
    actorName: string;
    roleName: string;
  }> = {},
) => ({
  id,
  orderId: 42,
  typeNotification: overrides.typeNotification ?? TypeNotification.UPDATE_ORDER_STATUS,
  fromStatus,
  toStatus,
  fromPayment: null,
  toPayment: null,
  note: overrides.note ?? null,
  createdAt: overrides.createdAt ?? timestamp,
  changedById: 7,
  changedBy: {
    id: 7,
    name: overrides.actorName ?? "Fixture User",
    phone_number: "0900000000",
    role: { name: overrides.roleName ?? "Điều phối" },
  },
  oldDeliveryPersonId: null,
  newDeliveryPersonId: null,
  oldDeliveryPerson: null,
  newDeliveryPerson: null,
  oldDeliveryAddress: null,
  newDeliveryAddress: null,
  oldDispatchNote: null,
  newDispatchNote: null,
  oldVehicleInfo: null,
  newVehicleInfo: null,
});

describe("Order detail task labels", () => {
  it("labels delivery rollback action consistently as Huỷ giao hàng", () => {
    const tasks = resolveOrderActionTasks({
      orderStatus: OrderStatus.DELIVERING,
      orderDelivery: OrderDelivery.DELIVERY,
      deliveryPersonId: 1,
      deliveryAddress: "Fixture",
      vehicleInfo: "51A",
      paymentStatus: PaymentStatus.NOT_CONFIRMED,
      allowedTransitions: [OrderStatus.PREPARED],
      canMarkNoStock: false,
      productionAllowedActions: [],
      deliveryCapabilities: { canEditAddress: false, canEditVehicle: false, canEditDispatchNote: false, canAssignAnyDriver: false },
      canDeleteOrder: false,
      paymentHasIntent: false,
      paymentLoadError: false,
      paymentCapabilities: { canView: false, canUpdate: false, canApprove: false },
      photoUploadCapabilities: { canUploadAny: false, canUploadBefore: false, canUploadAfter: false, canUploadReceipt: false },
      savedPhotoTypes: [],
    });
    const html = renderToStaticMarkup(<OrderDetailTaskMenu orderId={42} returnTo="/orders" tasks={tasks} />);
    expect(html).toContain(">Huỷ giao hàng</a>");
  });
});

describe("Order timeline single-log rendering", () => {
  it("renders each production transition once directly from OrderStatusLog", () => {
    const logs = [
      log(6, "STOCK_READY", "PREPARING", { createdAt: new Date(timestamp.getTime() + 300_000) }),
      log(5, "PULLING", "STOCK_READY", { createdAt: new Date(timestamp.getTime() + 240_000), actorName: "Kho năm", roleName: "Kho" }),
      log(4, "CUT_ORDER_CREATED", "PULLING", { createdAt: new Date(timestamp.getTime() + 180_000), actorName: "Thu mua bốn", roleName: "Thu mua" }),
      log(3, "CUT_ORDER_CREATED", "CUT_ORDER_CREATED", {
        createdAt: new Date(timestamp.getTime() + 120_000),
        actorName: "Sales đổi hướng",
        roleName: "Sales",
        note: "Đổi hướng lệnh cắt sang Đang kéo",
      }),
      log(2, "NO_STOCK", "CUT_ORDER_CREATED", { createdAt: new Date(timestamp.getTime() + 60_000), actorName: "Sales hai", roleName: "Sales" }),
      log(1, "CREATED", "NO_STOCK", { createdAt: timestamp, actorName: "Điều phối một", note: "Lý do thiếu hàng fixture" }),
    ];
    const html = renderToStaticMarkup(<OrderTimeline statusLogs={logs} />);
    expect(html.match(/Người cập nhật:/g)).toHaveLength(6);
    expect(html).not.toContain("Đợt ");
    expect(html).toContain("Lý do thiếu hàng fixture");
    expect(html).toContain("Đổi hướng lệnh cắt");
    expect(html).toContain("Đổi hướng lệnh cắt sang Đang kéo");
    expect(html).toContain("Đang kéo ➜ Đã có hàng");
    expect(html).toContain(`${STATUS_LABELS.STOCK_READY} ➜ ${STATUS_LABELS.PREPARING}`);
    for (const entry of logs) {
      expect(html).toContain(formatDateTime(entry.createdAt));
      expect(html).toContain(entry.changedBy.name);
    }
  });

  it("renders direct order creation with cut order as Tạo đơn (Lệnh cắt)", () => {
    const logs = [
      log(2, OrderStatus.NO_STOCK, OrderStatus.CUT_ORDER_CREATED, { createdAt: new Date(timestamp.getTime() + 60_000) }),
      log(1, null, OrderStatus.CUT_ORDER_CREATED, { typeNotification: TypeNotification.CREATE_ORDER }),
    ];

    const html = renderToStaticMarkup(<OrderTimeline statusLogs={logs} />);
    expect(html.match(/Người cập nhật:/g)).toHaveLength(2);
    expect(html).toContain("Tạo đơn (Lệnh cắt)");
    expect(html).toContain("Chưa có hàng ➜ Lệnh cắt");
  });
});
