import { Order, TypeNotification } from "@prisma/client";
import { UpdateOrderStatusInput } from "@/modules/orders/types";
import {
    NOTIFICATION_EVENT_CODES,
    ORDER_STATUS_EVENT_CODES,
    PAYMENT_STATUS_EVENT_CODES,
    type NotificationEventCode,
} from "../catalog";
import type { NotificationActor, NotificationEventDraft } from "../types";

export interface OrderChangeSet {
    statusChanged: boolean;
    paymentChanged: boolean;
    deliveryInfoChanged: boolean;
    deliveryPersonChanged: boolean;
}

/**
 * So sánh order hiện tại với input đã validate để xác định từng nhóm thay đổi độc lập.
 * Function không truy cập database và không quyết định permission hay recipient.
 */
export function detectOrderChanges(order: Order, input: UpdateOrderStatusInput): OrderChangeSet {
    // 1. Kiểm tra trạng thái đơn và trạng thái thanh toán
    const statusChanged = order.orderStatus !== input.toStatus;
    const paymentChanged = input.toPayment !== undefined && order.paymentStatus !== input.toPayment;

    // 2. Kiểm tra các trường thông tin giao hàng
    const deliveryInfoChanged =
        (input.deliveryAddress !== undefined && order.deliveryAddress !== input.deliveryAddress) ||
        (input.vehicleInfo !== undefined && order.vehicleInfo !== input.vehicleInfo) ||
        (input.dispatchNote !== undefined && order.dispatchNote !== input.dispatchNote);

    // 3. Kiểm tra người giao hàng riêng để có thể sinh event assign/unassign/reassign
    const deliveryPersonChanged =
        input.deliveryPersonId !== undefined && order.deliveryPersonId !== input.deliveryPersonId;

    return {
        statusChanged,
        paymentChanged,
        deliveryInfoChanged,
        deliveryPersonChanged,
    };
}

/**
 * Trả về true khi ít nhất một nhóm dữ liệu order có thay đổi.
 */
export function hasAnyOrderChange(changes: OrderChangeSet): boolean {
    return Object.values(changes).some(Boolean);
}

interface DeriveOrderEventsInput {
    order: Order;
    input: UpdateOrderStatusInput;
    changes: OrderChangeSet;
    actor: NotificationActor;
    logId: number;
}

/**
 * Chuyển OrderChangeSet thành các domain event notification cụ thể.
 * Một lần cập nhật có thể sinh nhiều event; không ưu tiên và làm mất event bằng switch.
 */
export function deriveOrderNotificationEvents({
    order,
    input,
    changes,
    actor,
    logId,
}: DeriveOrderEventsInput): NotificationEventDraft[] {
    const events: NotificationEventDraft[] = [];
    const newDeliveryPersonId = input.deliveryPersonId === undefined
        ? order.deliveryPersonId
        : input.deliveryPersonId;

    // 1. Chuẩn bị context chung cho tất cả event của lần cập nhật
    const context = {
        orderId: order.id,
        orderCode: order.orderCode,
        orderCreatorId: order.createdById,
        currentDeliveryPersonId: newDeliveryPersonId,
        oldDeliveryPersonId: order.deliveryPersonId,
        newDeliveryPersonId,
        actor,
        logId,
    };

    // 2. Sinh event trạng thái đơn nếu trạng thái thay đổi
    if (changes.statusChanged) {
        events.push({
            ...context,
            eventCode: ORDER_STATUS_EVENT_CODES[input.toStatus],
            typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
            toStatus: input.toStatus,
            toPayment: input.toPayment ?? order.paymentStatus,
        });
    }

    // 3. Sinh event thanh toán nếu trạng thái thanh toán thay đổi
    if (changes.paymentChanged && input.toPayment) {
        events.push({
            ...context,
            eventCode: PAYMENT_STATUS_EVENT_CODES[input.toPayment],
            typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
            toStatus: input.toStatus,
            toPayment: input.toPayment,
        });
    }

    // 4. Sinh event thông tin giao hàng độc lập với event đổi tài xế
    if (changes.deliveryInfoChanged) {
        events.push({
            ...context,
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
            typeNotification: TypeNotification.UPDATE_DELIVERY_INFO,
            toStatus: input.toStatus,
            toPayment: input.toPayment ?? order.paymentStatus,
        });
    }

    // 5. Phân loại event đổi tài xế theo assign, unassign hoặc reassign
    if (changes.deliveryPersonChanged) {
        let eventCode: NotificationEventCode = NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED;

        if (!order.deliveryPersonId && newDeliveryPersonId) {
            eventCode = NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED;
        } else if (order.deliveryPersonId && !newDeliveryPersonId) {
            eventCode = NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED;
        }

        events.push({
            ...context,
            eventCode,
            typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON,
            toStatus: input.toStatus,
            toPayment: input.toPayment ?? order.paymentStatus,
        });
    }

    return events;
}
