import { TypeNotification } from "@prisma/client";
import { NOTIFICATION_EVENT_CODES } from "./catalog";

const ORDER_LIST_TARGET_EVENTS = new Set<string>([
    NOTIFICATION_EVENT_CODES.ORDER_CREATED,
    NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
]);

interface NotificationTargetInput {
    eventCode?: string | null;
    typeNotification?: TypeNotification | null;
    orderId?: number | null;
    orderCode?: string | null;
    complaintId?: number | null;
    rootOrderId?: number | null;
}

/**
 * URL đích duy nhất cho mọi bề mặt notification.
 *
 * Event tạo/mở lại đơn mở danh sách đã lọc vì người nhận có thể chỉ có
 * collection scope (ví dụ delivery thấy đơn chưa phân công). Các event đổi
 * người giao hàng mở thẳng `/orders/[id]`.
 */
export function buildNotificationTargetUrl(input: NotificationTargetInput): string {
    if (
        input.eventCode === NOTIFICATION_EVENT_CODES.ORDER_DELETED
        || input.typeNotification === TypeNotification.DELETE_ORDER
    ) {
        return "/orders";
    }

    // Khi Kho chốt bù/đổi, snapshot.orderId là đơn con BH-KN{n} để Điều phối/Giao hàng mở thẳng xử lý.
    if (
        input.eventCode === NOTIFICATION_EVENT_CODES.COMPLAINT_PROCESSING
        && typeof input.orderId === "number"
        && Number.isInteger(input.orderId)
        && input.orderId > 0
    ) {
        return `/orders/${input.orderId}`;
    }

    if (
        input.typeNotification === TypeNotification.COMPLAINT_ACTIVITY
        && typeof input.complaintId === "number"
        && Number.isInteger(input.complaintId)
        && input.complaintId > 0
    ) {
        const rootId = typeof input.rootOrderId === "number" && input.rootOrderId > 0
            ? input.rootOrderId
            : input.orderId;
        if (typeof rootId === "number" && Number.isInteger(rootId) && rootId > 0) {
            return `/orders/${rootId}/complaints/${input.complaintId}`;
        }
    }

    const orderCode = input.orderCode?.trim();
    if (input.eventCode && ORDER_LIST_TARGET_EVENTS.has(input.eventCode) && orderCode) {
        return `/orders?search=${encodeURIComponent(orderCode)}`;
    }

    if (typeof input.orderId === "number" && Number.isInteger(input.orderId) && input.orderId > 0) {
        return `/orders/${input.orderId}`;
    }

    return "/orders";
}
