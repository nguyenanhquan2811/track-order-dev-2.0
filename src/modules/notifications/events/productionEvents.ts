import { TypeNotification } from "@prisma/client";
import type { ProductionRecordContext } from "@/lib/authorization/business-actions";
import { NOTIFICATION_EVENT_CODES as E } from "../catalog";
import type { NotificationActor, NotificationEventDraft } from "../types";

// Internal transaction context, never copied into the snapshot or the DTO.
export type OrderNotificationDraft = NotificationEventDraft & { productionRecord?: ProductionRecordContext };

export function deriveCutOrderCreatedEvent(
    productionRecord: ProductionRecordContext,
    orderCode: string,
    actor: NotificationActor,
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
        logId: null, // Production audit is separate from the legacy OrderStatusLog FK.
        toStatus: null,
        toPayment: null,
        productionRecord,
    };
}
