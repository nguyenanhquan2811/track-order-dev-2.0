import {
  OrderComplaintIssueType,
  OrderComplaintLogAction,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
} from "@prisma/client";

export const COMPLAINT_STATUS_LABELS: Record<OrderComplaintStatus, string> = {
  CREATED: "Đã tạo khiếu nại",
  INVESTIGATING: "Đang kiểm tra",
  INFORMED: "Đã thông tin",
  PROCESSING: "Đang xử lý",
  RESOLVED: "Đã xử lý",
  CANCELLED: "Đã huỷ",
};

export const COMPLAINT_VERDICT_LABELS: Record<OrderComplaintVerdict, string> = {
  INVALID: "Khiếu nại sai",
  VALID: "Khiếu nại đúng",
};

export const COMPLAINT_ISSUE_TYPE_LABELS: Record<OrderComplaintIssueType, string> = {
  QUANTITY: "Số lượng",
  QUALITY: "Chất lượng",
};

export const COMPLAINT_RESOLUTION_LABELS: Record<OrderComplaintResolution, string> = {
  INVALID_NO_ACTION: "Khiếu nại sai",
  NO_COMPENSATION: "Không bù",
  COMPENSATE: "Bù hàng",
  EXCHANGE: "Đổi hàng",
  NO_EXCHANGE: "Không đổi hàng",
};

export const COMPLAINT_RESOLUTION_SHORT_LABELS: Record<OrderComplaintResolution, string> = {
  INVALID_NO_ACTION: "Sai",
  NO_COMPENSATION: "Không bù",
  COMPENSATE: "Bù",
  EXCHANGE: "Đổi",
  NO_EXCHANGE: "Không đổi",
};

export const COMPLAINT_LOG_ACTION_LABELS: Record<OrderComplaintLogAction, string> = {
  CREATED: "Tạo phiếu khiếu nại",
  CONTENT_UPDATED: "Cập nhật nội dung phiếu",
  PHOTO_ADDED: "Thêm ảnh khiếu nại",
  PHOTO_REMOVED: "Xoá ảnh khiếu nại",
  STATUS_CHANGED: "Chuyển trạng thái",
  DECISION_RECORDED: "Ghi nhận kết luận kiểm tra",
  RETURNED_TO_INVESTIGATING: "Chuyển lại kiểm tra",
  CHILD_ORDER_CREATED: "Tạo đơn bù/đổi (KN)",
  AUTO_RESOLVED_BY_DELIVERY: "Tự động hoàn tất (đơn KN đã giao)",
  CANCELLED: "Huỷ khiếu nại",
};

export const COMPLAINT_STATUS_TONES: Record<OrderComplaintStatus, "created" | "investigating" | "informed" | "processing" | "resolved" | "cancelled"> = {
  CREATED: "created",
  INVESTIGATING: "investigating",
  INFORMED: "informed",
  PROCESSING: "processing",
  RESOLVED: "resolved",
  CANCELLED: "cancelled",
};

export const COMPLAINT_STEPPER_ORDER: readonly OrderComplaintStatus[] = [
  OrderComplaintStatus.CREATED,
  OrderComplaintStatus.INVESTIGATING,
  OrderComplaintStatus.INFORMED,
  OrderComplaintStatus.PROCESSING,
  OrderComplaintStatus.RESOLVED,
] as const;

export function summarizeComplaintDecision(complaint: {
  verdict: OrderComplaintVerdict | null;
  issueType: OrderComplaintIssueType | null;
  resolution: OrderComplaintResolution | null;
}): string | null {
  if (!complaint.verdict && !complaint.resolution) return null;
  if (complaint.verdict === OrderComplaintVerdict.INVALID) {
    return COMPLAINT_VERDICT_LABELS.INVALID;
  }
  const parts: string[] = [];
  if (complaint.verdict) parts.push(COMPLAINT_VERDICT_LABELS[complaint.verdict]);
  if (complaint.issueType) parts.push(COMPLAINT_ISSUE_TYPE_LABELS[complaint.issueType]);
  if (complaint.resolution) parts.push(COMPLAINT_RESOLUTION_LABELS[complaint.resolution]);
  return parts.join(" · ");
}
