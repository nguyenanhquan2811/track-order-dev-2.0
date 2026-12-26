import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import type { OrderDeliveryCapabilities } from "@/permissions/orderDeliveryCapabilities";
import { canEditAnyOrderDeliveryField } from "@/permissions/orderDeliveryCapabilities";
import {
  getMissingPreparedRequirements,
  PREPARED_REQUIREMENT_LABELS,
} from "./preparedRequirements";
import type { ProductionAction, ProductionTrack } from "./productionStateMachine";

export type ProductionRecordAction = ProductionAction | "UPLOAD_RECEIPT";

/**
 * Lọc ứng viên chuyển trạng thái đơn theo luật sản xuất (X1, X2, S01–S08)
 * độc lập với quyền đọc production của người xem.
 */
export function isTransitionAllowedByProduction(params: {
  orderStatus: OrderStatus;
  toStatus: OrderStatus;
  activeProductionStage: string | null;
}): boolean {
  const { orderStatus, toStatus, activeProductionStage } = params;
  // X1: CREATED -> NO_STOCK chỉ đi qua PRODUCTION.MARK_NO_STOCK (F01).
  if (orderStatus === OrderStatus.CREATED && toStatus === OrderStatus.NO_STOCK) {
    return false;
  }
  // X2: NO_STOCK -> PREPARING không bao giờ qua lệnh thường, kể cả khi chưa có case hoặc bị ẩn.
  if (orderStatus === OrderStatus.NO_STOCK && toStatus === OrderStatus.PREPARING) {
    return false;
  }
  if (activeProductionStage !== null) {
    const isCancelReopenOrNoStock =
      toStatus === OrderStatus.CANCELLED ||
      toStatus === OrderStatus.CREATED ||
      toStatus === OrderStatus.NO_STOCK;
    const isAllowedStockReadyToPreparing =
      activeProductionStage === "STOCK_READY" &&
      orderStatus === OrderStatus.STOCK_READY &&
      toStatus === OrderStatus.PREPARING;
    if (!isCancelReopenOrNoStock && !isAllowedStockReadyToPreparing) {
      return false;
    }
  }
  return true;
}

export type OrderActionTaskId =
  | "check_stock"
  | "finish"
  | "pickup"
  | "start"
  | "dispatch"
  | "vehicle"
  | "prepare"
  | "cut"
  | "start_cutting"
  | "finish_cutting"
  | "pulling"
  | "stock"
  | "switch_track"
  | "missing"
  | "photos"
  | "payment_ops"
  | "legacy_payment"
  | "create_complaint"
  | "rollback"
  | "reopen"
  | "cancel"
  | "delete";

export type OrderActionTaskGroup =
  | "handover"
  | "production"
  | "payment"
  | "delivery"
  | "status"
  | "photos"
  | "risky";

export interface OrderActionTask {
  id: OrderActionTaskId;
  label: string;
  group: OrderActionTaskGroup;
  riskLevel: "normal" | "risky";
  blocked: boolean;
  blockedReasons: string[];
  requiredPhotoTypes: PhotoType[];
  remediationTaskId?: OrderActionTaskId;
  missingSource?: "production_mark_no_stock" | "transition_no_stock";
}

export interface ResolveOrderActionTasksInput {
  orderStatus: OrderStatus;
  orderDelivery: OrderDelivery;
  deliveryPersonId: number | null;
  deliveryAddress: string | null;
  vehicleInfo: string | null;
  paymentStatus: PaymentStatus;
  allowedTransitions: readonly OrderStatus[];
  canMarkNoStock: boolean;
  productionAllowedActions: readonly ProductionRecordAction[];
  productionNextTrack?: ProductionTrack | null;
  deliveryCapabilities: OrderDeliveryCapabilities;
  canDeleteOrder: boolean;
  canCreateComplaint?: boolean;
  paymentHasIntent: boolean;
  paymentLoadError: boolean;
  paymentCapabilities: {
    canView: boolean;
    canUpdate: boolean;
    canApprove: boolean;
  };
  paymentNeedsApproval?: boolean;
  paymentHasRetryableQr?: boolean;
  paymentHasReconcilableTx?: boolean;
  photoUploadCapabilities: {
    canUploadAny: boolean;
    canUploadBefore: boolean;
    canUploadAfter: boolean;
    canUploadReceipt: boolean;
  };
  savedPhotoTypes: readonly PhotoType[];
}

export type DefaultOrderTaskSelection =
  | { kind: "selected"; taskId: OrderActionTaskId }
  | { kind: "unavailable"; requestedTask: string }
  | { kind: "choose_risky" }
  | { kind: "empty" };

const PHOTO_LABELS: Record<PhotoType, string> = {
  BEFORE_DELIVERY: "ảnh trước khi giao",
  AFTER_DELIVERY: "ảnh sau khi giao",
  RECEIPT: "phiếu giao có chữ ký",
  CONFIRM_RECEIPT_PAYMENT: "ảnh thanh toán",
  WAREHOUSE_RECEIPT: "ảnh chụp xác nhận nhập kho",
};

/**
 * Lấy danh sách loại ảnh minh chứng bắt buộc trước khi thực hiện bước giao/bàn giao.
 */
export function getRequiredDeliveryPhotoTypes(
  taskId: "start" | "pickup" | "finish",
  orderDelivery: OrderDelivery,
): PhotoType[] {
  if (taskId === "start") return [PhotoType.BEFORE_DELIVERY];
  if (taskId === "pickup") return [PhotoType.AFTER_DELIVERY];
  // Direct-signature ePOD persists the signature in the transactional snapshot;
  // paper RECEIPT remains available through the separate photo workflow.
  if (orderDelivery === OrderDelivery.DELIVERY) return [PhotoType.AFTER_DELIVERY];
  return [PhotoType.AFTER_DELIVERY];
}

/**
 * Kiểm tra các ảnh đã lưu trên server còn thiếu cho bước giao/bàn giao (X5).
 */
export function getMissingDeliveryPhotos(
  taskId: "start" | "pickup" | "finish",
  orderDelivery: OrderDelivery,
  savedPhotoTypes: readonly PhotoType[],
): PhotoType[] {
  const present = new Set(savedPhotoTypes);
  return getRequiredDeliveryPhotoTypes(taskId, orderDelivery).filter((type) => !present.has(type));
}

/**
 * Giải danh sách công việc hợp lệ theo quyền và trạng thái hiện tại của đơn.
 * Không sinh nhóm rỗng, không cấp quyền ngầm.
 */
export function resolveOrderActionTasks(input: ResolveOrderActionTasksInput): OrderActionTask[] {
  const tasks: OrderActionTask[] = [];
  const allowedSet = new Set(input.allowedTransitions);
  const savedSet = new Set(input.savedPhotoTypes);
  const prodSet = new Set(input.productionAllowedActions);
  const { deliveryCapabilities: dc } = input;

  const showDelivery =
    canEditAnyOrderDeliveryField(dc) &&
    input.orderStatus !== OrderStatus.DELIVERED &&
    input.orderStatus !== OrderStatus.CANCELLED;

  const hasDispatchFields = dc.canEditAddress || dc.canEditDispatchNote || dc.canAssignAnyDriver;
  const driverLockedOnDelivering = input.orderStatus === OrderStatus.DELIVERING;
  const dispatchHasEditableNonDriverField =
    dc.canEditAddress || dc.canEditDispatchNote || dc.canEditVehicle;

  if (showDelivery) {
    if (hasDispatchFields) {
      const onlyDriverLocked = driverLockedOnDelivering && !dispatchHasEditableNonDriverField;
      tasks.push({
        id: "dispatch",
        label: "Điều phối giao hàng",
        group: "delivery",
        riskLevel: "normal",
        blocked: onlyDriverLocked,
        blockedReasons: onlyDriverLocked
          ? ["Đang giao nên không thể đổi người phụ trách."]
          : [],
        requiredPhotoTypes: [],
      });
    } else if (dc.canEditVehicle) {
      tasks.push({
        id: "vehicle",
        label: "Cập nhật xe",
        group: "delivery",
        riskLevel: "normal",
        blocked: false,
        blockedReasons: [],
        requiredPhotoTypes: [],
      });
    }
  }

  const dispatchRemediation: OrderActionTaskId | undefined = showDelivery
    ? hasDispatchFields
      ? "dispatch"
      : dc.canEditVehicle
        ? "vehicle"
        : undefined
    : undefined;

  // Handover tasks (G)
  if (allowedSet.has(OrderStatus.DELIVERING)) {
    const missingDelivery = getMissingPreparedRequirements(input.orderDelivery, {
      deliveryAddress: input.deliveryAddress,
      vehicleInfo: input.vehicleInfo,
      deliveryPersonId: input.deliveryPersonId,
    });
    const missingPhotos = getMissingDeliveryPhotos("start", input.orderDelivery, input.savedPhotoTypes);
    const blockedReasons: string[] = [];
    if (missingDelivery.length > 0) {
      blockedReasons.push(
        `Thiếu thông tin điều phối: ${missingDelivery.map((r) => PREPARED_REQUIREMENT_LABELS[r]).join(", ")}.`,
      );
    }
    if (missingPhotos.length > 0) {
      blockedReasons.push(`Cần bổ sung ${missingPhotos.map((p) => PHOTO_LABELS[p]).join(" và ")}.`);
    }
    tasks.push({
      id: "start",
      label: "Bắt đầu giao hàng",
      group: "handover",
      riskLevel: "normal",
      blocked: blockedReasons.length > 0,
      blockedReasons,
      requiredPhotoTypes: getRequiredDeliveryPhotoTypes("start", input.orderDelivery),
      remediationTaskId: missingDelivery.length > 0 ? dispatchRemediation : undefined,
    });
  }

  if (input.orderStatus === OrderStatus.PREPARED && input.orderDelivery === OrderDelivery.SELF_PICKUP && allowedSet.has(OrderStatus.DELIVERED)) {
    const missingDelivery = getMissingPreparedRequirements(OrderDelivery.SELF_PICKUP, {
      deliveryAddress: input.deliveryAddress,
      vehicleInfo: input.vehicleInfo,
      deliveryPersonId: input.deliveryPersonId,
    });
    const missingPhotos = getMissingDeliveryPhotos("pickup", OrderDelivery.SELF_PICKUP, input.savedPhotoTypes);
    const blockedReasons: string[] = [];
    if (missingDelivery.length > 0) {
      blockedReasons.push(
        `Thiếu thông tin điều phối: ${missingDelivery.map((r) => PREPARED_REQUIREMENT_LABELS[r]).join(", ")}.`,
      );
    }
    if (missingPhotos.length > 0) {
      blockedReasons.push(`Cần bổ sung ${missingPhotos.map((p) => PHOTO_LABELS[p]).join(" và ")}.`);
    }
    tasks.push({
      id: "pickup",
      label: "Bàn giao cho khách",
      group: "handover",
      riskLevel: "normal",
      blocked: blockedReasons.length > 0,
      blockedReasons,
      requiredPhotoTypes: getRequiredDeliveryPhotoTypes("pickup", OrderDelivery.SELF_PICKUP),
      remediationTaskId: missingDelivery.length > 0 ? dispatchRemediation : undefined,
    });
  }

  if (input.orderStatus === OrderStatus.DELIVERING && allowedSet.has(OrderStatus.DELIVERED)) {
    tasks.push({
      id: "finish",
      label: "Hoàn tất giao hàng",
      group: "handover",
      riskLevel: "normal",
      // The photo gates completion, not entry into the signature step.
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: getRequiredDeliveryPhotoTypes("finish", input.orderDelivery),
    });
  }

  // Normal forward preparation transitions (CREATED / STOCK_READY -> PREPARING -> PREPARED)
  if (
    (input.orderStatus === OrderStatus.CREATED || input.orderStatus === OrderStatus.STOCK_READY) &&
    allowedSet.has(OrderStatus.PREPARING)
  ) {
    tasks.push({
      id: "prepare",
      label: "Bắt đầu soạn",
      group: "status",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  } else if (input.orderStatus === OrderStatus.PREPARING && allowedSet.has(OrderStatus.PREPARED)) {
    tasks.push({
      id: "prepare",
      label: "Hoàn tất soạn",
      group: "status",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  // Production actions V2
  if (prodSet.has("CREATE_CUT_ORDER")) {
    tasks.push({
      id: "cut",
      label: "Lập lệnh cắt",
      group: "production",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }
  if (prodSet.has("START_CUTTING")) {
    tasks.push({
      id: "start_cutting",
      label: "Xác nhận đang cắt",
      group: "production",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }
  if (prodSet.has("FINISH_CUTTING")) {
    tasks.push({
      id: "finish_cutting",
      label: "Xác nhận đã cắt xong",
      group: "production",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }
  if (prodSet.has("START_PULLING")) {
    tasks.push({
      id: "pulling",
      label: "Đang kéo",
      group: "production",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }
  if (prodSet.has("UPLOAD_RECEIPT") || prodSet.has("CONFIRM_WAREHOUSE_RECEIPT")) {
    tasks.push({
      id: "stock",
      label: "Xác nhận đã có hàng",
      group: "production",
      riskLevel: "normal",
      // Photo gates confirmation inside the task panel, not opening the upload step.
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [PhotoType.WAREHOUSE_RECEIPT],
    });
  }
  if (prodSet.has("SWITCH_TRACK")) {
    const currentTrack: ProductionTrack | null =
      input.orderStatus === OrderStatus.CUTTING
        ? "CUTTING"
        : input.orderStatus === OrderStatus.PULLING
          ? "PULLING"
          : input.productionNextTrack ?? null;
    if (currentTrack) {
      const switchLabel = currentTrack === "CUTTING" ? "Chuyển sang Đang kéo" : "Chuyển sang Đang cắt";
      tasks.push({
        id: "switch_track",
        label: switchLabel,
        group: "production",
        riskLevel: "normal",
        blocked: false,
        blockedReasons: [],
        requiredPhotoTypes: [],
      });
    }
  }

  // Missing / No-stock (F01 or S03-S05 re-mark)
  if (input.canMarkNoStock) {
    tasks.push({
      id: "missing",
      label: "Ghi nhận thiếu hàng",
      group: "production",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
      missingSource: "production_mark_no_stock",
    });
  } else if (allowedSet.has(OrderStatus.NO_STOCK)) {
    tasks.push({
      id: "missing",
      label: "Ghi nhận thiếu hàng",
      group: "risky",
      riskLevel: "risky",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
      missingSource: "transition_no_stock",
    });
  }

  // Dashboard links to this read-only chooser. Selecting a branch only changes
  // local task selection; the existing prepare/missing command remains explicit.
  if (input.orderStatus === OrderStatus.CREATED && tasks.some((task) => task.id === "prepare" || task.id === "missing")) {
    tasks.push({
      id: "check_stock",
      label: "Kiểm tra hàng",
      group: "status",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  // Delivery photos task:
  // - Always when DELIVERED & has upload privilege (E03)
  // - Also when PREPARED/DELIVERING and user has upload privilege WITHOUT an embedding handover task (e.g. coordinator with UPDATE_INFOR)
  const hasHandoverEmbed = tasks.some((t) => t.id === "start" || t.id === "pickup" || t.id === "finish");
  if (
    input.photoUploadCapabilities.canUploadAny &&
    (input.orderStatus === OrderStatus.DELIVERED || !hasHandoverEmbed)
  ) {
    tasks.push({
      id: "photos",
      label: input.orderStatus === OrderStatus.DELIVERED ? "Chỉnh sửa ảnh giao hàng" : "Ảnh giao hàng",
      group: "photos",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  // Payment (P01)
  const showPayment =
    input.paymentCapabilities.canView ||
    input.paymentCapabilities.canUpdate ||
    input.paymentCapabilities.canApprove;
  if (showPayment) {
    if (input.paymentHasIntent || input.paymentLoadError) {
      const label = input.paymentNeedsApproval
        ? "Duyệt thanh toán"
        : input.paymentHasReconcilableTx
          ? "Đối soát thanh toán"
          : input.paymentHasRetryableQr
            ? "Thử lại tạo QR"
            : "Thanh toán chuyển khoản";
      tasks.push({
        id: "payment_ops",
        label,
        group: "payment",
        riskLevel: "normal",
        blocked: false,
        blockedReasons: [],
        requiredPhotoTypes: [],
      });
    } else {
      tasks.push({
        id: "legacy_payment",
        label: input.paymentNeedsApproval ? "Duyệt thanh toán" : "Cập nhật thanh toán",
        group: "payment",
        riskLevel: "normal",
        blocked: false,
        blockedReasons: [],
        requiredPhotoTypes: [],
      });
    }
  }

  if (input.canCreateComplaint) {
    tasks.push({
      id: "create_complaint",
      label: "Tạo phiếu khiếu nại",
      group: "status",
      riskLevel: "normal",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  // Risky actions (never preselected)
  if (input.orderStatus === OrderStatus.DELIVERING && allowedSet.has(OrderStatus.PREPARED)) {
    tasks.push({
      id: "rollback",
      label: "Huỷ giao hàng",
      group: "risky",
      riskLevel: "risky",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  if (input.orderStatus === OrderStatus.CANCELLED && allowedSet.has(OrderStatus.CREATED)) {
    tasks.push({
      id: "reopen",
      label: "Mở lại đơn",
      group: "risky",
      riskLevel: "risky",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  if (allowedSet.has(OrderStatus.CANCELLED)) {
    tasks.push({
      id: "cancel",
      label: "Hủy đơn",
      group: "risky",
      riskLevel: "risky",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  if (input.canDeleteOrder) {
    tasks.push({
      id: "delete",
      label: "Xóa đơn hàng",
      group: "risky",
      riskLevel: "risky",
      blocked: false,
      blockedReasons: [],
      requiredPhotoTypes: [],
    });
  }

  // Keep reference to savedSet for future use / suppress unused warning if needed
  void savedSet;
  return tasks;
}

/**
 * Chọn công việc mặc định theo §2.4 protocol:
 * Đích rõ từ URL → bàn giao của G → bước sản xuất đang tới lượt → thanh toán chờ xử lý
 * → bổ sung điều phối còn thiếu → bước tiến đơn thường → việc an toàn còn lại.
 * Không tự chọn việc rủi ro.
 */
export function resolveDefaultOrderTask(
  tasks: readonly OrderActionTask[],
  requestedTask?: string | null,
  hints?: {
    deliveryMissingRequired?: boolean;
    paymentActionPending?: boolean;
  },
): DefaultOrderTaskSelection {
  if (requestedTask && requestedTask.trim().length > 0) {
    const found = tasks.find((task) => task.id === requestedTask);
    return found
      ? { kind: "selected", taskId: found.id }
      : { kind: "unavailable", requestedTask };
  }

  if (tasks.length === 0) {
    return { kind: "empty" };
  }

  const pick = (ids: readonly OrderActionTaskId[]) => tasks.find((task) => ids.includes(task.id));

  // 1. Assigned driver handover
  const handover = pick(["finish", "pickup", "start"]);
  if (handover) return { kind: "selected", taskId: handover.id };

  // 2. Active production step (do not preselect switch_track over forward work)
  const activeProduction = pick(["cut", "start_cutting", "finish_cutting", "pulling", "stock"]);
  if (activeProduction) return { kind: "selected", taskId: activeProduction.id };

  // 3. Pending payment decision / retry / reconcile
  if (hints?.paymentActionPending) {
    const payment = pick(["payment_ops", "legacy_payment"]);
    if (payment) return { kind: "selected", taskId: payment.id };
  }

  // 4. Missing dispatch info
  if (hints?.deliveryMissingRequired) {
    const dispatch = pick(["dispatch", "vehicle"]);
    if (dispatch && !dispatch.blocked) return { kind: "selected", taskId: dispatch.id };
  }

  // 5. Normal forward transition
  const forward = pick(["prepare"]);
  if (forward) return { kind: "selected", taskId: forward.id };

  // 6. Remaining non-risky tasks
  const safeRemaining = tasks.find((task) => task.riskLevel === "normal");
  if (safeRemaining) return { kind: "selected", taskId: safeRemaining.id };

  // 7. Only risky tasks exist: show selection list without pre-selecting or pre-confirming
  return { kind: "choose_risky" };
}
