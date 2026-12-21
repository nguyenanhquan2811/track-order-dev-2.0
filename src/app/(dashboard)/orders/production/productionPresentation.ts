import type { OrderStatus } from "@prisma/client";
import type { ProductionDetail, ProductionQueueItem } from "@/modules/orders/productionQueries";
import { productionStageLabel } from "@/modules/orders/productionStageLabels";

export { productionStageLabel };

export function nextProductionActionHint(actions: ProductionQueueItem["allowedActions"]): string | null {
  if (actions.includes("CREATE_CUT_ORDER")) return "Cần lập lệnh cắt";
  if (actions.includes("CONFIRM_SUPPLIER_ORDER")) return "Cần đặt NCC";
  if (actions.includes("START_PULLING")) return "Cần xác nhận đang kéo";
  if (actions.includes("CONFIRM_WAREHOUSE_RECEIPT") || actions.includes("UPLOAD_RECEIPT")) {
    return "Cần chứng từ & nhập kho";
  }
  if (actions.includes("CONFIRM_STOCK_READY")) return "Cần xác nhận đã có hàng";
  return null;
}

type OrderSnapshot = { id: number; version: number; orderStatus: OrderStatus };
type OrderLog = { id: number; orderId: number | null; fromStatus: OrderStatus | null; toStatus: OrderStatus };
type LogLabels = Partial<Record<number, { from?: string; to?: string }>>;
type ProductionStatus = Pick<ProductionDetail, "orderId" | "orderVersion" | "case" | "stage">;

/**
 * Production stages are now official first-class OrderStatus values.
 * No fake relabeling of PREPARING / PREPARED is needed.
 */
export function getProductionOrderPresentation(
  _order: OrderSnapshot,
  _detail: ProductionStatus | null,
  _newestFirst: readonly OrderLog[],
): { statusLabel?: string; logLabels?: LogLabels } {
  void _order;
  void _detail;
  void _newestFirst;
  return {};
}
