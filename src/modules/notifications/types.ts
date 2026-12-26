import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import type { NotificationEventCode } from "./catalog";

export interface NotificationActor {
    id: number | null;
    name: string;
    type?: "USER" | "SYSTEM" | "CUSTOMER";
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
    /** Optional fields for complaint lifecycle notifications. */
    complaintId?: number | null;
    complaintCode?: string | null;
    rootOrderId?: number | null;
    rootOrderCode?: string | null;
    complaintStatus?: string | null;
    complaintResolution?: string | null;
    cancellationReason?: string | null;
    changeNote?: string | null;
    hasReplacementOrder?: boolean;
    /** Optional preloaded order snapshot to skip redundant tx.order.findUnique reads. */
    orderSnapshot?: {
        orderCode: string;
        customerName: string | null;
        deliveryAddress: string | null;
        deliveryPersonName: string | null;
    };
}

export interface NotificationEventSnapshot {
    orderId: number;
    orderCode: string;
    actorName: string;
    /** Các trường optional giúp đọc an toàn notification cũ trước khi snapshot được mở rộng. */
    customerName?: string | null;
    deliveryAddress?: string | null;
    currentDeliveryPersonName?: string | null;
    actorType?: "USER" | "SYSTEM" | "CUSTOMER";
    /** Dữ liệu before/after lấy từ audit log để description nói rõ thay đổi thực tế. */
    fromStatus?: OrderStatus | null;
    fromPayment?: PaymentStatus | null;
    changeNote?: string | null;
    oldDeliveryAddress?: string | null;
    newDeliveryAddress?: string | null;
    oldVehicleInfo?: string | null;
    newVehicleInfo?: string | null;
    oldDispatchNote?: string | null;
    newDispatchNote?: string | null;
    toStatus: OrderStatus | null;
    toPayment: PaymentStatus | null;
    oldDeliveryPersonName: string | null;
    newDeliveryPersonName: string | null;
    /** Optional complaint snapshot fields for deep links and copy. */
    complaintId?: number | null;
    complaintCode?: string | null;
    rootOrderId?: number | null;
    rootOrderCode?: string | null;
    complaintStatus?: string | null;
    complaintResolution?: string | null;
    cancellationReason?: string | null;
}

export interface PreparedNotificationRecipient {
    notificationId: number;
    userId: number;
    eventId: number;
    eventCode: NotificationEventCode;
    typeNotification: TypeNotification;
    createdAt: Date;
    snapshot: NotificationEventSnapshot;
    /** Quyền của chính recipient, không phải quyền của actor tạo event. */
    viewerPermissions: string[];
}

export interface NotificationPresentation {
    title: string;
    label: string;
    description: string;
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
