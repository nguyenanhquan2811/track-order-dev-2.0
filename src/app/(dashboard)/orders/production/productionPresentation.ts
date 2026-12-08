import type { OrderStatus } from "@prisma/client";
import type { ProductionDetail } from "@/modules/orders/productionQueries";

export const productionStageLabel: Record<ProductionDetail["stage"], string> = {
  AWAITING_CUT_ORDER: "Chưa có hàng",
  CUT_ORDER_CREATED: "Đã lên lệnh cắt",
  SUPPLIER_ORDERED: "Đã đặt NCC",
  PULLING: "Đang kéo hàng (Cảng → Kho)",
  WAREHOUSE_RECEIVED: "Đã nhập kho",
  CUTTING: "Đang cắt",
  CUT: "Đã cắt",
};

type OrderSnapshot = { id: number; version: number; orderStatus: OrderStatus };
type OrderLog = { id: number; orderId: number | null; fromStatus: OrderStatus | null; toStatus: OrderStatus };
type LogLabels = Partial<Record<number, { from?: string; to?: string }>>;
type ProductionStatus = Pick<ProductionDetail, "orderId" | "orderVersion" | "case" | "stage">;

const cutLabels: Partial<Record<OrderStatus, string>> = {
  PREPARING: productionStageLabel.CUTTING,
  PREPARED: productionStageLabel.CUT,
};

// Used only to identify display labels in the existing log, not to authorize actions.
const previousCutStatus: Partial<Record<OrderStatus, readonly OrderStatus[]>> = {
  PREPARING: ["NO_STOCK"],
  PREPARED: ["PREPARING", "DELIVERING"],
  DELIVERING: ["PREPARED"],
  DELIVERED: ["PREPARED", "DELIVERING"],
};

function activeCutLogLabels(order: OrderSnapshot, newestFirst: readonly OrderLog[]): LogLabels | undefined {
  const labels: LogLabels = {};
  let expected = order.orderStatus;
  for (const log of newestFirst) {
    if (log.orderId !== order.id || log.fromStatus === log.toStatus) continue;
    const { fromStatus, toStatus } = log;
    if (toStatus !== expected || fromStatus === null || !previousCutStatus[toStatus]?.includes(fromStatus)) return undefined;

    const from = cutLabels[fromStatus];
    const to = cutLabels[toStatus];
    if (from || to) labels[log.id] = { from, to };

    // NO_STOCK → PREPARING anchors this active case. Never relabel a past cycle.
    if (fromStatus === "NO_STOCK") return labels;
    expected = fromStatus;
  }
  return undefined;
}

export function getProductionOrderPresentation(
  order: OrderSnapshot,
  detail: ProductionStatus | null,
  newestFirst: readonly OrderLog[],
): { cutStage?: "CUTTING" | "CUT"; statusLabel?: string; logLabels?: LogLabels } {
  if (!detail?.case || detail.orderId !== order.id || detail.orderVersion !== order.version) return {};

  const { stage } = detail;
  const { orderStatus } = order;
  if (stage === "CUTTING" && orderStatus === "PREPARING" ||
    stage === "CUT" && (orderStatus === "PREPARED" || orderStatus === "DELIVERING" || orderStatus === "DELIVERED")) {
    return { cutStage: stage, statusLabel: cutLabels[orderStatus], logLabels: activeCutLogLabels(order, newestFirst) };
  }
  return {};
}
