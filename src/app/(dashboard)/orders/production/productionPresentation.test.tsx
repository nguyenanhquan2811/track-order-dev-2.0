import type { OrderStatus } from "@prisma/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { STATUS_LABELS } from "@/modules/orders/transitions";
import type { ProductionHistoryEntry } from "@/modules/orders/productionQueries";
import { formatDateTime } from "@/shared/utils/dateTime";
import OrderBasicInfor from "@/shared/components/order/OrderBasicInfor";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import { OrderStatusActions } from "../[id]/OrderStatusActions";
import { getProductionOrderPresentation } from "./productionPresentation";

vi.mock("@/shared/components/order/OrderBasicInforEdit", () => ({ default: () => null }));
vi.mock("@/shared/components/CopyButton", () => ({ CopyButton: () => null }));
vi.mock("@/modules/tracking/client/GenerateTrackingLinkButton", () => ({ default: () => null }));
vi.mock("@/modules/orders/actions", () => ({ transitionOrderStatusCommand: vi.fn() }));
vi.mock("@/shared/hooks/useDirtyGuard", () => ({ useDirtyGuard: () => ({ markClean: vi.fn(), markDirty: vi.fn() }) }));
vi.mock("../[id]/OrderActionPanelContext", () => ({
  useOrderActionPanel: () => ({ version: 9, refresh: vi.fn(), deliveryIsDirty: false, deliverySnapshot: {
    deliveryAddress: null, vehicleInfo: null, deliveryPersonId: null, dispatchNote: null,
  } }),
}));

const timestamp = new Date("2026-12-08T02:00:00Z");
const detail = {
  orderId: 42, orderVersion: 9,
  case: { caseId: `c${"2".repeat(24)}`, cycle: 2, caseVersion: 5 }, stage: "CUT",
} as const;
const snapshot = (orderStatus: OrderStatus) => ({ id: 42, version: 9, orderStatus });
const log = (id: number, fromStatus: OrderStatus, toStatus: OrderStatus) => ({
  id, orderId: 42, fromStatus, toStatus, createdAt: timestamp, note: null,
  fromPayment: null, toPayment: null, changedBy: null, changedById: null,
  oldDeliveryPerson: null, newDeliveryPerson: null, oldDeliveryPersonId: null,
  oldDeliveryAddress: null, newDeliveryAddress: null, oldVehicleInfo: null, newVehicleInfo: null,
});
const activeLogs = [log(12, "PREPARING", "PREPARED"), log(11, "NO_STOCK", "PREPARING")];
const renderBadge = (orderStatus: OrderStatus, statusLabel?: string) => renderToStaticMarkup(
  <OrderBasicInfor
    orderId={42} version={9} orderStatus={orderStatus} statusLabel={statusLabel}
    orderCode="FIXTURE-42" createdAt={timestamp} createdBy={{ name: "Fixture" }} customerName="Khách fixture"
    orderType="NORMAL4" orderDelivery="DELIVERY" paymentStatus="NOT_CONFIRMED"
    salesNote={null} totalAmount={null} canEdit={false} canManageTracking={false}
  />,
);

describe("Current production labels on order detail", () => {
  it("renders the current production labels without changing the underlying order status", () => {
    const preparing = snapshot("PREPARING");
    const prepared = snapshot("PREPARED");
    const a = getProductionOrderPresentation(preparing, { ...detail, stage: "CUTTING" }, [activeLogs[1]]);
    const b = getProductionOrderPresentation(prepared, detail, activeLogs);
    expect(renderBadge(preparing.orderStatus, a.statusLabel)).toContain(">Đang cắt</span>");
    expect(renderBadge(prepared.orderStatus, b.statusLabel)).toContain(">Đã cắt</span>");
  });

  it("renders existing warehouse-prep labels on in-stock orders", () => {
    for (const status of ["PREPARING", "PREPARED"] as const) {
      const presentation = getProductionOrderPresentation(snapshot(status), null, []);
      expect(renderBadge(status, presentation.statusLabel)).toContain(`>${STATUS_LABELS[status]}</span>`);
    }
  });

  it("does not use a mismatched case, an unconfirmed legacy case, a stale version or an incompatible status", () => {
    const order = snapshot("PREPARED");
    for (const other of [{ ...detail, orderId: 41 }, { ...detail, case: null }, { ...detail, orderVersion: 8 }, { ...detail, stage: "CUTTING" as const }]) {
      expect(getProductionOrderPresentation(order, other, activeLogs)).toEqual({});
    }
  });

  it("leaves the delivery badge alone and renders the existing delivery return action as Đã cắt", () => {
    const delivering = snapshot("DELIVERING");
    const result = getProductionOrderPresentation(delivering, detail, [log(13, "PREPARED", "DELIVERING"), ...activeLogs]);
    expect(result).toMatchObject({ cutStage: "CUT", logLabels: { 13: { from: "Đã cắt" } } });
    expect(renderBadge(delivering.orderStatus, result.statusLabel)).toContain(`>${STATUS_LABELS.DELIVERING}</span>`);
    const renderButtons = (labels?: { PREPARED: string }) => renderToStaticMarkup(
      <OrderStatusActions orderId={42} orderCode="FIXTURE-42" currentStatus="DELIVERING"
        orderDelivery="DELIVERY" allowedTransitions={["PREPARED"]} statusLabels={labels} />,
    );
    expect(renderButtons({ PREPARED: "Đã cắt" })).toContain(">Đã cắt</button>");
    expect(renderButtons()).toContain(`>${STATUS_LABELS.PREPARED}</button>`);
  });
});

describe("Order timeline cutting labels", () => {
  it("shows each persisted production step with its actor and time without duplicating compatibility rows", () => {
    const steps = [
      ["MARK_NO_STOCK", null, "AWAITING_CUT_ORDER", "Điều phối một"],
      ["CREATE_CUT_ORDER", "AWAITING_CUT_ORDER", "CUT_ORDER_CREATED", "Sales hai"],
      ["CONFIRM_SUPPLIER_ORDER", "CUT_ORDER_CREATED", "SUPPLIER_ORDERED", "Thu mua ba"],
      ["START_PULLING", "SUPPLIER_ORDERED", "PULLING", "Thu mua bốn"],
      ["CONFIRM_WAREHOUSE_RECEIPT", "PULLING", "WAREHOUSE_RECEIVED", "Kho năm"],
      ["START_CUTTING", "WAREHOUSE_RECEIVED", "CUTTING", "Điều phối sáu"],
      ["FINISH_CUTTING", "CUTTING", "CUT", "Điều phối bảy"],
      ["CLOSE_CASE", "CUT", null, null],
    ] as const;
    const events: ProductionHistoryEntry[] = steps.map(([action, fromStage, toStage, actorName], version) => ({
      id: `fixture-${version}`, cycle: 2, version, action, fromStage, toStage, actorId: version + 1, actorName,
      createdAt: new Date(timestamp.getTime() + version * 60_000),
    }));
    const matching = (v: number, from: OrderStatus, to: OrderStatus) => ({
      ...log(v, from, to), changedById: events[v].actorId, createdAt: events[v].createdAt,
      note: v === 0 ? "Lý do thiếu hàng fixture" : null,
    });
    const logs = [matching(0, "CREATED", "NO_STOCK"), matching(5, "NO_STOCK", "PREPARING"), matching(6, "PREPARING", "PREPARED"),
      log(40, "CREATED", "PREPARING")];
    const html = renderToStaticMarkup(<OrderTimeline statusLogs={logs} productionEvents={events} />);
    expect(html.match(/Người cập nhật:/g)).toHaveLength(9);
    expect(html.match(/Lượt 2 · Người cập nhật:/g)).toHaveLength(8);
    expect(html).toContain("Lý do thiếu hàng fixture");
    expect(html).toContain(`${STATUS_LABELS.CREATED} ➜ ${STATUS_LABELS.PREPARING}`);
    expect(html).toContain("Đang kéo hàng (Cảng → Kho) ➜ Đã nhập kho");
    expect(html).toContain("Đã nhập kho ➜ Đang cắt");
    expect(html).toContain("Đang cắt ➜ Đã cắt");
    expect(html).toContain("Đã cắt ➜ Kết thúc lượt sản xuất");
    expect(html).toContain("Không còn thông tin");
    expect(html.indexOf("Điều phối bảy")).toBeLessThan(html.indexOf("Điều phối một"));
    for (const event of events) {
      expect(html).toContain(formatDateTime(event.createdAt));
      if (event.actorName) expect(html).toContain(event.actorName);
    }
  });

  it("labels the current cycle only; the previous in-stock cycle and same-status edits keep their wording", () => {
    const logs = [log(13, "PREPARED", "PREPARED"), ...activeLogs, log(10, "CREATED", "NO_STOCK"), log(9, "CANCELLED", "CREATED"),
      log(8, "PREPARED", "CANCELLED"), log(7, "PREPARING", "PREPARED"), log(6, "CREATED", "PREPARING")];
    const presentation = getProductionOrderPresentation(snapshot("PREPARED"), detail, logs);
    expect(Object.keys(presentation.logLabels ?? {}).sort()).toEqual(["11", "12"]);
    const html = renderToStaticMarkup(<OrderTimeline statusLogs={logs} statusLabels={presentation.logLabels} />);
    expect(html).toContain("Đang cắt ➜ Đã cắt");
    expect(html).toContain(`${STATUS_LABELS.PREPARING} ➜ ${STATUS_LABELS.PREPARED}`);
    expect(html).toContain("Thay đổi thông tin đơn hàng");
  });

  it("handles a delivery rollback and direct customer pickup without relabelling delivery statuses", () => {
    const returned = getProductionOrderPresentation(snapshot("PREPARED"), detail, [
      log(14, "DELIVERING", "PREPARED"), log(13, "PREPARED", "DELIVERING"), ...activeLogs,
    ]);
    expect(returned.logLabels).toMatchObject({ 14: { to: "Đã cắt" }, 13: { from: "Đã cắt" } });
    const delivered = getProductionOrderPresentation(snapshot("DELIVERED"), detail, [log(13, "PREPARED", "DELIVERED"), ...activeLogs]);
    expect(delivered.statusLabel).toBeUndefined();
    expect(delivered.logLabels).toMatchObject({ 13: { from: "Đã cắt" } });
  });

  it("keeps old log labels when the latest chain cannot be confirmed", () => {
    for (const logs of [[activeLogs[0]], [activeLogs[0], log(11, "CREATED", "PREPARING")], [log(14, "NO_STOCK", "CANCELLED"), ...activeLogs]]) {
      expect(getProductionOrderPresentation(snapshot("PREPARED"), detail, logs)).toMatchObject({ statusLabel: "Đã cắt", logLabels: undefined });
    }
  });
});
