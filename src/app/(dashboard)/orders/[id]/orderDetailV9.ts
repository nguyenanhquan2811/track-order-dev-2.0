import { OrderStatus } from "@prisma/client";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";

/** Presentation only: the server-supplied task list remains the authority. */
export function classifyOrderDetailTasks(
  tasks: readonly OrderActionTask[],
  options?: { preferDispatch?: boolean },
) {
  const dispatch = options?.preferDispatch
    ? tasks.find((task) => task.id === "dispatch" && task.riskLevel === "normal" && !task.blocked)
    : undefined;
  const forward: OrderActionTaskId[] = ["finish", "pickup", "start", "cut", "supplier", "pulling", "stock", "cutting_start", "cutting_finish", "prepare"];
  const primary = dispatch ?? forward.map((id) => tasks.find((task) => task.id === id && task.riskLevel === "normal")).find(Boolean);
  const secondary = tasks.filter((task) => task.id !== primary?.id && !["dispatch", "vehicle"].includes(task.id) && (task.id !== "check_stock" || (!tasks.some((item) => item.id === "missing") && !primary)));
  return { primary, secondary };
}

export function nextResponsible(input: {
  status: OrderStatus;
  productionStage?: string | null;
  creator: string;
  driver?: string | null;
}): string | null {
  if (input.status === OrderStatus.DELIVERED || input.status === OrderStatus.CANCELLED) return null;
  if (input.productionStage === "AWAITING_CUT_ORDER") return input.creator;
  if (input.productionStage === "CUT_ORDER_CREATED" || input.productionStage === "SUPPLIER_ORDERED") return "Thu mua";
  if (input.productionStage === "PULLING") return "Kho";
  if (input.productionStage === "WAREHOUSE_RECEIVED" || input.productionStage === "CUTTING") return "Điều phối";
  if (input.status === OrderStatus.PREPARED || input.status === OrderStatus.DELIVERING) return input.driver || "Chưa gán";
  if (input.status === OrderStatus.CREATED || input.status === OrderStatus.PREPARING) return "Điều phối";
  return null;
}

export function nextWork(status: OrderStatus, productionStage?: string | null): string | null {
  if (status === OrderStatus.DELIVERED || status === OrderStatus.CANCELLED) return null;
  const stages: Record<string, string> = {
    AWAITING_CUT_ORDER: "Lập lệnh cắt",
    CUT_ORDER_CREATED: "Xác nhận đặt NCC",
    SUPPLIER_ORDERED: "Xác nhận đang kéo hàng",
    PULLING: "Xác nhận nhập kho",
    WAREHOUSE_RECEIVED: "Bắt đầu cắt",
    CUTTING: "Xác nhận đã cắt",
  };
  if (productionStage && stages[productionStage]) return stages[productionStage];
  if (status === OrderStatus.CREATED) return "Bắt đầu soạn";
  if (status === OrderStatus.PREPARING) return "Hoàn tất soạn";
  if (status === OrderStatus.PREPARED) return "Bàn giao hoặc giao hàng";
  if (status === OrderStatus.DELIVERING) return "Hoàn tất giao hàng";
  return null;
}

export function taskHref(orderId: number, returnTo: string, taskId: OrderActionTaskId): string {
  const params = new URLSearchParams({ view: "actions", task: taskId });
  if (returnTo && returnTo !== "/orders") params.set("returnTo", returnTo);
  return `/orders/${orderId}?${params.toString()}`;
}
