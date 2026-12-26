import { OrderStatus } from "@prisma/client";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import type { ProductionTrack } from "@/modules/orders/domain/productionStateMachine";

/** Presentation only: the server-supplied task list remains the authority. */
export function classifyOrderDetailTasks(
  tasks: readonly OrderActionTask[],
  options?: { preferDispatch?: boolean; showDispatchAction?: boolean },
) {
  const allowDispatch = options?.showDispatchAction ?? false;
  const visibleTasks = allowDispatch ? tasks : tasks.filter((task) => task.id !== "dispatch");
  const dispatch = options?.preferDispatch && allowDispatch
    ? visibleTasks.find((task) => task.id === "dispatch" && task.riskLevel === "normal" && !task.blocked)
    : undefined;
  const forward: OrderActionTaskId[] = [
    "finish",
    "pickup",
    "start",
    "cut",
    "start_cutting",
    "finish_cutting",
    "pulling",
    "stock",
    "prepare",
  ];
  const primary = dispatch ?? forward.map((id) => visibleTasks.find((task) => task.id === id && task.riskLevel === "normal")).find(Boolean);
  const secondary = visibleTasks.filter((task) => task.id !== primary?.id && (task.id !== "check_stock" || (!visibleTasks.some((item) => item.id === "missing") && !primary)));
  return { primary, secondary };
}

export function nextResponsible(input: {
  status: OrderStatus;
  productionStage?: string | null;
  nextTrack?: ProductionTrack | null;
  creator: string;
  driver?: string | null;
}): string | null {
  const driver = input.driver?.trim() || null;
  if (input.status === OrderStatus.DELIVERED || input.status === OrderStatus.CANCELLED) return null;
  if (input.status === OrderStatus.NO_STOCK || input.productionStage === "AWAITING_CUT_ORDER") return input.creator;
  if (input.status === OrderStatus.CUT_ORDER_CREATED || input.productionStage === "CUT_ORDER_CREATED") {
    if (input.nextTrack === "CUTTING") return "Điều phối";
    if (input.nextTrack === "PULLING") return "Thu mua";
    return "Điều phối / Thu mua";
  }
  if (input.status === OrderStatus.CUTTING || input.productionStage === "CUTTING") return "Điều phối";
  if (input.status === OrderStatus.PULLING || input.productionStage === "PULLING") return "Kho";
  if (
    input.status === OrderStatus.STOCK_READY ||
    input.productionStage === "STOCK_READY" ||
    input.status === OrderStatus.CREATED ||
    input.status === OrderStatus.PREPARING
  ) {
    return driver || "Điều phối";
  }
  if (input.status === OrderStatus.PREPARED || input.status === OrderStatus.DELIVERING) {
    return driver || "Chưa gán";
  }
  return null;
}

export function nextWork(
  status: OrderStatus,
  productionStage?: string | null,
  nextTrack?: ProductionTrack | null,
): string | null {
  if (status === OrderStatus.DELIVERED || status === OrderStatus.CANCELLED) return null;
  if (productionStage === "CUT_ORDER_CREATED" || status === OrderStatus.CUT_ORDER_CREATED) {
    if (nextTrack === "CUTTING") return "Xác nhận đang cắt";
    if (nextTrack === "PULLING") return "Xác nhận đang kéo";
    return "Chọn hướng xử lý lệnh cắt";
  }
  const stages: Record<string, string> = {
    AWAITING_CUT_ORDER: "Lập lệnh cắt",
    CUTTING: "Xác nhận đã cắt xong",
    PULLING: "Chụp ảnh xác nhận đã có hàng",
    STOCK_READY: "Bắt đầu soạn",
  };
  if (productionStage && stages[productionStage]) return stages[productionStage];
  if (status === OrderStatus.NO_STOCK) return "Lập lệnh cắt";
  if (status === OrderStatus.CUTTING) return "Xác nhận đã cắt xong";
  if (status === OrderStatus.PULLING) return "Chụp ảnh xác nhận đã có hàng";
  if (status === OrderStatus.STOCK_READY || status === OrderStatus.CREATED) return "Bắt đầu soạn";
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

const TASK_DESCRIPTIONS: Partial<Record<OrderActionTaskId, string>> = {
  dispatch: "Địa chỉ, người giao, xe",
  vehicle: "Đổi xe giao",
  start: "Chụp ảnh trước khi giao",
  pickup: "Khách tự lấy tại kho",
  finish: "Chụp ảnh & ký nhận",
  prepare: "Cập nhật soạn hàng",
  check_stock: "Có hàng hoặc thiếu hàng",
  cut: "Gửi yêu cầu cắt hàng",
  start_cutting: "Tiếp nhận và bắt đầu cắt",
  finish_cutting: "Hoàn tất cắt, báo đã có hàng",
  pulling: "Xác nhận đã đặt NCC & chuyển kéo",
  stock: "Chụp ảnh nhập kho & báo có hàng",
  switch_track: "Đổi hướng Đang cắt / Đang kéo",
  missing: "Báo người tạo lập lệnh cắt",
  photos: "Xem, bổ sung ảnh",
  payment_ops: "Đối soát chuyển khoản",
  legacy_payment: "Cập nhật, duyệt thanh toán",
  create_complaint: "Ghi nhận phản ánh & ảnh khiếu nại",
  rollback: "Trả về Đã soạn",
  reopen: "Đưa về Đã tạo",
  cancel: "Dừng xử lý, giữ hồ sơ",
  delete: "Xóa vĩnh viễn",
};

/** Presentation-only one-line helper text for secondary action rows. */
export function taskDescription(taskId: OrderActionTaskId): string | undefined {
  return TASK_DESCRIPTIONS[taskId];
}
