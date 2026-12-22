import type { ProductionStage, ProductionTrack } from "./domain/productionStateMachine";

export const productionStageLabel: Record<ProductionStage, string> = {
  AWAITING_CUT_ORDER: "Chưa có hàng",
  CUT_ORDER_CREATED: "Lệnh cắt",
  CUTTING: "Đang cắt",
  PULLING: "Đang kéo",
  STOCK_READY: "Đã có hàng",
};

export const productionTrackLabel: Record<ProductionTrack, string> = {
  CUTTING: "Đang cắt",
  PULLING: "Đang kéo",
};
