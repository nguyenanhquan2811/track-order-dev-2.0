import type {
  OrderComplaintIssueType,
  OrderComplaintLogAction,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderStatus,
} from "@prisma/client";

export interface ComplaintSummaryItem {
  id: number;
  orderId: number;
  sequence: number;
  code: string;
  status: OrderComplaintStatus;
  verdict: OrderComplaintVerdict | null;
  issueType: OrderComplaintIssueType | null;
  resolution: OrderComplaintResolution | null;
  note: string;
  resolutionNote: string | null;
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  replacementOrder: {
    id: number;
    orderCode: string;
    orderStatus: OrderStatus;
    deliveryPersonId: number | null;
  } | null;
  _count: { photos: number };
}

export interface ComplaintLogView {
  id: number;
  action: OrderComplaintLogAction;
  fromStatus: OrderComplaintStatus | null;
  toStatus: OrderComplaintStatus | null;
  fromResolution: OrderComplaintResolution | null;
  toResolution: OrderComplaintResolution | null;
  note: string | null;
  createdAt: Date;
  actorName: string;
}
