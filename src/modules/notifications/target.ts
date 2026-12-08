import { TypeNotification } from "@prisma/client";
import { NOTIFICATION_EVENT_CODES } from "./catalog";

const ORDER_LIST_TARGET_EVENTS = new Set<string>([
    NOTIFICATION_EVENT_CODES.ORDER_CREATED,
    NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
    NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
    NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
    NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED,
]);

interface NotificationTargetInput {
    eventCode?: string | null;
    typeNotification?: TypeNotification | null;
    orderId?: number | null;
    orderCode?: string | null;
}

/**
 * URL đích duy nhất cho mọi bề mặt notification.
 *
 * Event tạo/gán người giao mở danh sách đã lọc vì người nhận có thể chỉ có
 * collection scope (ví dụ delivery thấy đơn chưa phân công), không có detail
 * scope của order tại thời điểm click.
 */
export function buildNotificationTargetUrl(input: NotificationTargetInput): string {
    if (input.eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED) {
        // Shared inbox/realtime/push consumers carry an event code, not a case ID.
        // Never fall through to the broader order detail route.
        return "/orders/production";
    }
    if (
        input.eventCode === NOTIFICATION_EVENT_CODES.ORDER_DELETED
        || input.typeNotification === TypeNotification.DELETE_ORDER
    ) {
        return "/orders";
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
