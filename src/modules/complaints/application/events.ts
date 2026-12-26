import "server-only";

import { OrderComplaintResolution, OrderComplaintStatus, OrderStatus, TypeNotification } from "@prisma/client";
import type { NotificationEventCode } from "@/modules/notifications/catalog";
import type { OrderNotificationDraft } from "@/modules/notifications/events/productionEvents";
import type { NotificationActor } from "@/modules/notifications/types";

export interface ComplaintNotificationInput {
  eventCode: NotificationEventCode;
  complaintId: number;
  complaintCode: string;
  complaintStatus: OrderComplaintStatus;
  complaintResolution?: OrderComplaintResolution | null;
  rootOrderId: number;
  rootOrderCode: string;
  orderCreatorId: number;
  targetOrderId?: number;
  targetOrderCode?: string;
  currentDeliveryPersonId?: number | null;
  toStatus?: OrderStatus | null;
  changeNote?: string | null;
  cancellationReason?: string | null;
  hasReplacementOrder?: boolean;
  orderSnapshot?: {
    orderCode: string;
    customerName: string | null;
    deliveryAddress: string | null;
    deliveryPersonName: string | null;
  };
  actor: NotificationActor;
}

export function buildComplaintNotificationEvent(input: ComplaintNotificationInput): OrderNotificationDraft {
  const orderId = input.targetOrderId ?? input.rootOrderId;
  const orderCode = input.targetOrderCode ?? input.rootOrderCode;
  return {
    eventCode: input.eventCode,
    typeNotification: TypeNotification.COMPLAINT_ACTIVITY,
    orderId,
    orderCode,
    orderCreatorId: input.orderCreatorId,
    currentDeliveryPersonId: input.currentDeliveryPersonId ?? null,
    oldDeliveryPersonId: input.currentDeliveryPersonId ?? null,
    newDeliveryPersonId: input.currentDeliveryPersonId ?? null,
    actor: input.actor,
    logId: null,
    toStatus: input.toStatus ?? null,
    toPayment: null,
    complaintId: input.complaintId,
    complaintCode: input.complaintCode,
    rootOrderId: input.rootOrderId,
    rootOrderCode: input.rootOrderCode,
    complaintStatus: input.complaintStatus,
    complaintResolution: input.complaintResolution ?? null,
    cancellationReason: input.cancellationReason ?? null,
    changeNote: input.changeNote ?? null,
    hasReplacementOrder: Boolean(input.hasReplacementOrder),
    ...(input.orderSnapshot ? { orderSnapshot: input.orderSnapshot } : {}),
  };
}
