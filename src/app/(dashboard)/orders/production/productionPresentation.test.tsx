import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import type { ProductionHistoryEntry } from "@/modules/orders/productionQueries";
import { resolveOrderActionTasks } from "@/modules/orders/domain/orderDetailActions";
import { STATUS_LABELS } from "@/modules/orders/transitions";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import { formatDateTime } from "@/shared/utils/dateTime";
import { OrderDetailTaskMenu } from "../[id]/OrderDetailTaskMenu";
import { getProductionOrderPresentation, nextProductionActionHint } from "./productionPresentation";

const timestamp = new Date("2026-08-01T08:00:00.000Z");
const log = (id: number, fromStatus: OrderStatus | null, toStatus: OrderStatus) => ({
  id,
  orderId: 42,
  typeNotification: null,
  fromStatus,
  toStatus,
  fromPayment: null,
  toPayment: null,
  note: null,
  createdAt: timestamp,
  changedById: 7,
  changedBy: { id: 7, name: "Fixture User", phone_number: "0900000000", role: { name: "Điều phối" } },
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

describe("Official production order presentation", () => {
  it("never camouflages official order statuses and provides accurate action hints", () => {
    expect(
      getProductionOrderPresentation(
        { id: 42, version: 3, orderStatus: "WAREHOUSE_RECEIVED" },
        { orderId: 42, orderVersion: 3, stage: "WAREHOUSE_RECEIVED", case: { caseId: "c111111111111111111111111", cycle: 1, caseVersion: 4 } },
        [log(1, "PULLING", "WAREHOUSE_RECEIVED")],
      ),
    ).toEqual({});

    expect(nextProductionActionHint(["CREATE_CUT_ORDER"])).toBe("Cần lập lệnh cắt");
    expect(nextProductionActionHint(["CONFIRM_SUPPLIER_ORDER"])).toBe("Cần đặt NCC");
    expect(nextProductionActionHint(["START_PULLING"])).toBe("Cần xác nhận đang kéo");
    expect(nextProductionActionHint(["UPLOAD_RECEIPT"])).toBe("Cần chứng từ & nhập kho");
    expect(nextProductionActionHint(["CONFIRM_STOCK_READY"])).toBe("Cần xác nhận đã có hàng");
    expect(nextProductionActionHint([])).toBeNull();
  });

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

describe("Order timeline production steps", () => {
  it("merges matching status logs and production events with cycle badge Đợt N", () => {
    const steps = [
      ["MARK_NO_STOCK", null, "AWAITING_CUT_ORDER", "Điều phối một"],
      ["CREATE_CUT_ORDER", "AWAITING_CUT_ORDER", "CUT_ORDER_CREATED", "Sales hai"],
      ["CONFIRM_SUPPLIER_ORDER", "CUT_ORDER_CREATED", "SUPPLIER_ORDERED", "Thu mua ba"],
      ["START_PULLING", "SUPPLIER_ORDERED", "PULLING", "Thu mua bốn"],
      ["CONFIRM_WAREHOUSE_RECEIPT", "PULLING", "WAREHOUSE_RECEIVED", "Kho năm"],
      ["CONFIRM_STOCK_READY", "WAREHOUSE_RECEIVED", "STOCK_READY", "Điều phối sáu"],
      ["CLOSE_CASE", "STOCK_READY", null, "Điều phối bảy"],
    ] as const;
    const events: ProductionHistoryEntry[] = steps.map(([action, fromStage, toStage, actorName], version) => ({
      id: `fixture-${version}`,
      cycle: 2,
      version,
      action,
      fromStage,
      toStage,
      actorId: version + 1,
      actorName,
      createdAt: new Date(timestamp.getTime() + version * 60_000),
    }));
    const matching = (v: number, from: OrderStatus, to: OrderStatus) => ({
      ...log(v, from, to),
      changedById: events[v].actorId,
      createdAt: events[v].createdAt,
      note: v === 0 ? "Lý do thiếu hàng fixture" : null,
    });
    const logs = [
      matching(0, "CREATED", "NO_STOCK"),
      matching(1, "NO_STOCK", "CUT_ORDER_CREATED"),
      matching(2, "CUT_ORDER_CREATED", "SUPPLIER_ORDERED"),
      matching(3, "SUPPLIER_ORDERED", "PULLING"),
      matching(4, "PULLING", "WAREHOUSE_RECEIVED"),
      matching(5, "WAREHOUSE_RECEIVED", "STOCK_READY"),
      log(40, "STOCK_READY", "PREPARING"),
    ];
    const html = renderToStaticMarkup(<OrderTimeline statusLogs={logs} productionEvents={events} />);
    expect(html.match(/Người cập nhật:/g)).toHaveLength(8);
    expect(html.match(/Đợt 2 · Người cập nhật:/g)).toHaveLength(7);
    expect(html).toContain("Lý do thiếu hàng fixture");
    expect(html).toContain(`${STATUS_LABELS.STOCK_READY} ➜ ${STATUS_LABELS.PREPARING}`);
    expect(html).toContain("Đang kéo ➜ Đã nhập kho");
    expect(html).toContain("Đã nhập kho ➜ Đã có hàng");
    expect(html).toContain("Đã có hàng ➜ Đóng hồ sơ đợt cắt");
    for (const event of events) {
      expect(html).toContain(formatDateTime(event.createdAt));
      if (event.actorName) expect(html).toContain(event.actorName);
    }
  });

  it("renders direct order creation with cut order as a single Tạo đơn (Lệnh cắt) entry", () => {
    const events: ProductionHistoryEntry[] = [
      {
        id: "create-cut-1",
        cycle: 1,
        version: 0,
        action: "CREATE_CUT_ORDER",
        fromStage: null,
        toStage: "CUT_ORDER_CREATED",
        actorId: 7,
        actorName: "Sales tạo đơn",
        createdAt: timestamp,
      },
      {
        id: "create-cut-2",
        cycle: 2,
        version: 0,
        action: "CREATE_CUT_ORDER",
        fromStage: null,
        toStage: "CUT_ORDER_CREATED",
        actorId: 7,
        actorName: "Sales tạo đơn",
        createdAt: new Date(timestamp.getTime() + 60_000),
      },
    ];
    const logs = [
      log(1, null, OrderStatus.CUT_ORDER_CREATED),
      { ...log(2, OrderStatus.NO_STOCK, OrderStatus.CUT_ORDER_CREATED), createdAt: new Date(timestamp.getTime() + 60_000) },
    ];

    const html = renderToStaticMarkup(<OrderTimeline statusLogs={logs} productionEvents={events} />);
    expect(html.match(/Người cập nhật:/g)).toHaveLength(2);
    expect(html).toContain("Tạo đơn (Lệnh cắt)");
    expect(html).toContain("Đợt 1 · Người cập nhật:");
    expect(html).toContain("Chưa có hàng ➜ Lệnh cắt");
    expect(html).toContain("Đợt 2 · Người cập nhật:");
  });
});
