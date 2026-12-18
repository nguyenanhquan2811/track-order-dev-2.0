import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import {
    NOTIFICATION_EVENT_CODES,
    PAYMENT_STATUS_EVENT_CODES,
} from "../catalog";
import type { NotificationActor, NotificationEventDraft } from "../types";

interface OrderEventContext {
    orderId: number;
    orderCode: string;
    orderCreatorId: number;
    currentDeliveryPersonId: number | null;
    actor: NotificationActor;
    logId: number | null;
    toStatus: OrderStatus | null;
    toPayment: PaymentStatus | null;
}

/**
 * Tạo phần context dùng chung cho các lifecycle event không đi qua order update form.
 */
function buildLifecycleEventContext(context: OrderEventContext) {
    return {
        orderId: context.orderId,
        orderCode: context.orderCode,
        orderCreatorId: context.orderCreatorId,
        currentDeliveryPersonId: context.currentDeliveryPersonId,
        oldDeliveryPersonId: context.currentDeliveryPersonId,
        newDeliveryPersonId: context.currentDeliveryPersonId,
        actor: context.actor,
        logId: context.logId,
        toStatus: context.toStatus,
        toPayment: context.toPayment,
    };
}

/**
 * Tạo notification event cho hành động tạo đơn hàng.
 */
export function buildOrderCreatedEvent(context: OrderEventContext): NotificationEventDraft {
    return {
        ...buildLifecycleEventContext(context),
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
        typeNotification: TypeNotification.CREATE_ORDER,
    };
}

/**
 * Tạo notification event khi thông tin cơ bản của đơn thay đổi.
 */
export function buildOrderBasicInfoUpdatedEvent(context: OrderEventContext): NotificationEventDraft {
    return {
        ...buildLifecycleEventContext(context),
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED,
        typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO,
    };
}

/**
 * Tạo notification event thanh toán cho luồng upload chứng từ lúc tạo đơn.
 */
export function buildOrderPaymentEvent(context: OrderEventContext): NotificationEventDraft {
    if (!context.toPayment) {
        throw new Error("toPayment required for payment notification event");
    }

    return {
        ...buildLifecycleEventContext(context),
        eventCode: PAYMENT_STATUS_EVENT_CODES[context.toPayment],
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
    };
}

/**
 * Tạo notification event xóa đơn trước khi order relation bị xóa.
 */
export function buildOrderDeletedEvent(context: OrderEventContext): NotificationEventDraft {
    return {
        ...buildLifecycleEventContext(context),
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELETED,
        typeNotification: TypeNotification.DELETE_ORDER,
    };
}
