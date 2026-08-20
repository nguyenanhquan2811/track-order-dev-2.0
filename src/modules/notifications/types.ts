import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import type { NotificationEventCode } from "./catalog";

export interface NotificationActor {
    id: number;
    name: string;
}

export interface OrderNotificationContext {
    orderId: number;
    orderCode: string;
    orderCreatorId: number;
    currentDeliveryPersonId: number | null;
    oldDeliveryPersonId: number | null;
    newDeliveryPersonId: number | null;
    actor: NotificationActor;
}

export interface NotificationEventDraft extends OrderNotificationContext {
    eventCode: NotificationEventCode;
    typeNotification: TypeNotification;
    logId: number | null;
    toStatus: OrderStatus | null;
    toPayment: PaymentStatus | null;
}

export interface NotificationEventSnapshot {
    orderId: number;
    orderCode: string;
    actorName: string;
    toStatus: OrderStatus | null;
    toPayment: PaymentStatus | null;
    oldDeliveryPersonName: string | null;
    newDeliveryPersonName: string | null;
}

export interface PreparedNotificationRecipient {
    notificationId: number;
    userId: number;
    eventId: number;
    eventCode: NotificationEventCode;
    typeNotification: TypeNotification;
    createdAt: Date;
    snapshot: NotificationEventSnapshot;
}

export interface PreparedNotificationBatch {
    recipients: PreparedNotificationRecipient[];
    pushDeliveryIds: number[];
}

export interface WebPushPayloadV1 {
    version: 1;
    notificationId: number;
    eventCode: NotificationEventCode;
    title: string;
    body: string;
    url: string;
    tag: string;
    createdAt: string;
}
