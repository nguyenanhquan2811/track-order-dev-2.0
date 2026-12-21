import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import type { ProductionRecordContext } from "@/lib/authorization/business-actions";
import { NOTIFICATION_EVENT_CODES as E, ORDER_STATUS_EVENT_CODES } from "../catalog";
import type { NotificationActor, NotificationEventDraft } from "../types";

// Internal transaction context, never copied into the snapshot or the DTO.
export type OrderNotificationDraft = NotificationEventDraft & { productionRecord?: ProductionRecordContext };

export function deriveCutOrderCreatedEvent(
    productionRecord: ProductionRecordContext,
    orderCode: string,
    actor: NotificationActor,
    logId: number | null = null,
): OrderNotificationDraft {
    return {
        eventCode: E.ORDER_PRODUCTION_CUT_ORDER_CREATED,
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
        orderId: productionRecord.orderId,
        orderCreatorId: productionRecord.createdById,
        orderCode,
        currentDeliveryPersonId: productionRecord.deliveryPersonId,
        oldDeliveryPersonId: null,
        newDeliveryPersonId: null,
        actor,
        logId,
        toStatus: null,
        toPayment: null,
        productionRecord,
    };
}

export function deriveProductionStatusEvent(params: {
    productionRecord: ProductionRecordContext;
    orderCode: string;
    toStatus: OrderStatus;
    toPayment: PaymentStatus;
    actor: NotificationActor;
    logId: number | null;
}): OrderNotificationDraft {
    const { productionRecord, orderCode, toStatus, toPayment, actor, logId } = params;
    if (toStatus === OrderStatus.CUT_ORDER_CREATED) {
        return deriveCutOrderCreatedEvent(productionRecord, orderCode, actor, logId);
    }
    return {
        eventCode: ORDER_STATUS_EVENT_CODES[toStatus],
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
        orderId: productionRecord.orderId,
        orderCreatorId: productionRecord.createdById,
        orderCode,
        currentDeliveryPersonId: productionRecord.deliveryPersonId,
        oldDeliveryPersonId: productionRecord.deliveryPersonId,
        newDeliveryPersonId: productionRecord.deliveryPersonId,
        actor,
        logId,
        toStatus,
        toPayment,
        productionRecord,
    };
}
