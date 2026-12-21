import type { HistoricalProductionStage, ProductionStage } from "./domain/productionStateMachine";

export const productionStageLabel: Record<ProductionStage, string> = {
  AWAITING_CUT_ORDER: "Chưa có hàng",
  CUT_ORDER_CREATED: "Lệnh cắt",
  SUPPLIER_ORDERED: "Đã đặt NCC",
  PULLING: "Đang kéo",
  WAREHOUSE_RECEIVED: "Đã nhập kho",
  STOCK_READY: "Đã có hàng",
};

export const historicalProductionStageLabel: Record<HistoricalProductionStage, string> = {
  ...productionStageLabel,
  CUTTING: "Đang cắt",
  CUT: "Đã cắt",
};
