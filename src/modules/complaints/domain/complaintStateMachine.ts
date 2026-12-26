import {
  OrderComplaintIssueType,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderStatus,
} from "@prisma/client";

export const OPEN_COMPLAINT_STATUSES: readonly OrderComplaintStatus[] = [
  OrderComplaintStatus.CREATED,
  OrderComplaintStatus.INVESTIGATING,
  OrderComplaintStatus.INFORMED,
  OrderComplaintStatus.PROCESSING,
] as const;

export const TERMINAL_COMPLAINT_STATUSES: readonly OrderComplaintStatus[] = [
  OrderComplaintStatus.RESOLVED,
  OrderComplaintStatus.CANCELLED,
] as const;

export const REDELIVERY_RESOLUTIONS: readonly OrderComplaintResolution[] = [
  OrderComplaintResolution.COMPENSATE,
  OrderComplaintResolution.EXCHANGE,
] as const;

export const NON_REDELIVERY_RESOLUTIONS: readonly OrderComplaintResolution[] = [
  OrderComplaintResolution.INVALID_NO_ACTION,
  OrderComplaintResolution.NO_COMPENSATION,
  OrderComplaintResolution.NO_EXCHANGE,
] as const;

export function formatComplaintCode(sequence: number): string {
  return `KN${sequence}`;
}

export function formatComplaintOrderCode(rootOrderCode: string, sequence: number): string {
  return `${rootOrderCode}-${formatComplaintCode(sequence)}`;
}

export function isComplaintOrder(order: { parentOrderId: number | null | undefined }): boolean {
  return order.parentOrderId !== null && order.parentOrderId !== undefined;
}

export function isComplaintOpen(status: OrderComplaintStatus): boolean {
  return OPEN_COMPLAINT_STATUSES.includes(status);
}

export function isComplaintTerminal(status: OrderComplaintStatus): boolean {
  return TERMINAL_COMPLAINT_STATUSES.includes(status);
}

export function isRedeliveryResolution(resolution: OrderComplaintResolution): boolean {
  return REDELIVERY_RESOLUTIONS.includes(resolution);
}

export function canCreateComplaintOnRootOrder(order: {
  orderStatus: OrderStatus;
  parentOrderId: number | null;
}): boolean {
  // Chỉ mở tạo khiếu nại khi đơn gốc đã giao (nếu gọi từ đơn KN, caller quy về đơn gốc trước).
  return order.parentOrderId === null && order.orderStatus === OrderStatus.DELIVERED;
}

export function canUpdateComplaintContent(status: OrderComplaintStatus): boolean {
  return isComplaintOpen(status);
}

export function canAcceptComplaintReview(status: OrderComplaintStatus): boolean {
  return status === OrderComplaintStatus.CREATED;
}

export function canDecideComplaint(status: OrderComplaintStatus): boolean {
  return status === OrderComplaintStatus.INVESTIGATING;
}

export function canReturnComplaintToReview(status: OrderComplaintStatus): boolean {
  return status === OrderComplaintStatus.INFORMED;
}

export function canResolveComplaintManually(status: OrderComplaintStatus): boolean {
  return status === OrderComplaintStatus.INFORMED;
}

export function canAutoResolveComplaintByDelivery(status: OrderComplaintStatus): boolean {
  return status === OrderComplaintStatus.PROCESSING;
}

export function canCancelComplaint(
  status: OrderComplaintStatus,
  replacementOrderStatus?: OrderStatus | null,
): { allowed: true } | { allowed: false; reason: string } {
  if (status === OrderComplaintStatus.RESOLVED) {
    return { allowed: false, reason: "Phiếu khiếu nại đã xử lý xong, không thể huỷ." };
  }
  if (status === OrderComplaintStatus.CANCELLED) {
    return { allowed: false, reason: "Phiếu khiếu nại đã được huỷ trước đó." };
  }
  if (replacementOrderStatus === OrderStatus.DELIVERED) {
    return { allowed: false, reason: "Đơn bù/đổi (KN) đã giao thành công, không thể huỷ phiếu khiếu nại." };
  }
  return { allowed: true };
}

export interface ComplaintDecisionInput {
  verdict: OrderComplaintVerdict;
  issueType: OrderComplaintIssueType | null;
  resolution: OrderComplaintResolution;
}

export function validateComplaintDecision(
  input: ComplaintDecisionInput,
): { ok: true; nextStatus: OrderComplaintStatus; spawnsReplacementOrder: boolean } | { ok: false; message: string } {
  const { verdict, issueType, resolution } = input;

  if (verdict === OrderComplaintVerdict.INVALID) {
    if (issueType !== null) {
      return { ok: false, message: "Khiếu nại sai không được chọn phân loại số lượng/chất lượng." };
    }
    if (resolution !== OrderComplaintResolution.INVALID_NO_ACTION) {
      return { ok: false, message: "Khiếu nại sai chỉ đi kèm hướng xử lý 'Khiếu nại sai'." };
    }
    return { ok: true, nextStatus: OrderComplaintStatus.INFORMED, spawnsReplacementOrder: false };
  }

  if (issueType === OrderComplaintIssueType.QUANTITY) {
    if (
      resolution !== OrderComplaintResolution.NO_COMPENSATION &&
      resolution !== OrderComplaintResolution.COMPENSATE
    ) {
      return { ok: false, message: "Khiếu nại về số lượng chỉ chọn 'Không bù' hoặc 'Bù hàng'." };
    }
    const spawns = resolution === OrderComplaintResolution.COMPENSATE;
    return {
      ok: true,
      nextStatus: spawns ? OrderComplaintStatus.PROCESSING : OrderComplaintStatus.INFORMED,
      spawnsReplacementOrder: spawns,
    };
  }

  if (issueType === OrderComplaintIssueType.QUALITY) {
    if (
      resolution !== OrderComplaintResolution.EXCHANGE &&
      resolution !== OrderComplaintResolution.NO_EXCHANGE
    ) {
      return { ok: false, message: "Khiếu nại về chất lượng chỉ chọn 'Đổi hàng' hoặc 'Không đổi hàng'." };
    }
    const spawns = resolution === OrderComplaintResolution.EXCHANGE;
    return {
      ok: true,
      nextStatus: spawns ? OrderComplaintStatus.PROCESSING : OrderComplaintStatus.INFORMED,
      spawnsReplacementOrder: spawns,
    };
  }

  return { ok: false, message: "Khiếu nại đúng bắt buộc chọn loại lỗi Số lượng hoặc Chất lượng." };
}
