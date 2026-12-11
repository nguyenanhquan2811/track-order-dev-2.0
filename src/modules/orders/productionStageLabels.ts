import type { ProductionStage } from "./domain/productionStateMachine";

export const productionStageLabel: Record<ProductionStage, string> = {
  AWAITING_CUT_ORDER: "Chưa có hàng",
  CUT_ORDER_CREATED: "Đã lên lệnh cắt",
  SUPPLIER_ORDERED: "Đã đặt NCC",
  PULLING: "Đang kéo hàng",
  WAREHOUSE_RECEIVED: "Đã nhập kho",
  CUTTING: "Đang cắt",
  CUT: "Đã cắt",
};
