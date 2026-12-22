import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { isOrderInResolvedScope } from "@/lib/authorization/scopes/order-scope.server";
import type { AuthorizationSubject } from "@/lib/authorization/subject";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
import type { OrderNotificationDraft } from "../events/productionEvents";

const DELIVERY_PERSON_EVENTS = new Set<string>([
    NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
    NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
    NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED,
]);

const COLLECTION_SCOPE_EVENTS = new Set<string>([
    NOTIFICATION_EVENT_CODES.ORDER_CREATED,
    // CREATED sau lần tạo đầu tiên là luồng mở lại CANCELLED → CREATED. Khi đơn
    // chưa gán, delivery cần cùng UNASSIGNED collection scope như order.created.
    NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
]);

/**
 * Quyết định audience theo business scope của từng event.
 *
 * Event tạo/mở lại đơn dùng collection scope để người có quyền nhận/giao đơn được
 * thấy order chưa phân công mà không mở rộng quyền xem chi tiết. Các event còn lại
 * dùng detail scope hiện tại; riêng thay đổi người giao vẫn báo cho người cũ/mới
 * trực tiếp vì quan hệ hiện tại có thể đã mất sau mutation.
 */
export function canReceiveNotificationEvent(
    subject: AuthorizationSubject,
    event: OrderNotificationDraft,
    requiredPermissions: readonly string[],
): boolean {
    if (event.eventCode === NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK) {
        return event.toStatus === "NO_STOCK"
            && subject.roleSlug === "sales" && subject.id === event.orderCreatorId
            && authorizeBusinessAction(subject, BUSINESS_ACTIONS.ORDER.DETAIL_VIEW, {
                createdById: event.orderCreatorId, deliveryPersonId: event.currentDeliveryPersonId,
            }).allowed;
    }
    if (event.eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED) {
        const record = event.productionRecord;
        if (subject.roleSlug !== "procurement" || !record || record.orderId !== event.orderId
            || record.createdById !== event.orderCreatorId || record.deliveryPersonId !== event.currentDeliveryPersonId
            || record.activeCase?.stage !== "CUT_ORDER_CREATED"
            || record.activeCase?.nextTrack !== "PULLING") return false;
        const context = { kind: "record", record } as const;
        return authorizeBusinessAction(subject, BUSINESS_ACTIONS.PRODUCTION.VIEW_DETAIL, context).allowed
            && authorizeBusinessAction(subject, BUSINESS_ACTIONS.PRODUCTION.START_PULLING, context).allowed;
    }
    if (event.eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CUTTING) {
        const record = event.productionRecord;
        if (subject.roleSlug !== "coordinator" || !record || record.orderId !== event.orderId
            || record.createdById !== event.orderCreatorId || record.deliveryPersonId !== event.currentDeliveryPersonId
            || record.activeCase?.stage !== "CUT_ORDER_CREATED"
            || record.activeCase?.nextTrack !== "CUTTING") return false;
        const context = { kind: "record", record } as const;
        return authorizeBusinessAction(subject, BUSINESS_ACTIONS.PRODUCTION.VIEW_DETAIL, context).allowed
            && authorizeBusinessAction(subject, BUSINESS_ACTIONS.PRODUCTION.START_CUTTING, context).allowed;
    }

    const permissionDecision = authorizeBusinessAction(
        subject,
        BUSINESS_ACTIONS.NOTIFICATION.EVENT_RECEIVE,
        { requiredPermissions },
    );
    if (!permissionDecision.allowed) return false;

    if (DELIVERY_PERSON_EVENTS.has(event.eventCode)) {
        const affectedUserIds = new Set([
            event.oldDeliveryPersonId,
            event.newDeliveryPersonId,
        ].filter((id): id is number => typeof id === "number"));
        if (affectedUserIds.has(subject.id)) return true;
    }

    const orderContext = {
        createdById: event.orderCreatorId,
        deliveryPersonId: event.currentDeliveryPersonId,
    };

    if (COLLECTION_SCOPE_EVENTS.has(event.eventCode)) {
        const listDecision = authorizeBusinessAction(
            subject,
            BUSINESS_ACTIONS.ORDER.LIST_VIEW,
            undefined,
        );
        return listDecision.allowed
            && isOrderInResolvedScope(subject, orderContext, listDecision.scope);
    }

    const orderDetailAllowed = authorizeBusinessAction(
        subject,
        BUSINESS_ACTIONS.ORDER.DETAIL_VIEW,
        orderContext,
    ).allowed;
    if (orderDetailAllowed) return true;

    if (event.productionRecord) {
        return authorizeBusinessAction(
            subject,
            BUSINESS_ACTIONS.PRODUCTION.VIEW_DETAIL,
            { kind: "record", record: event.productionRecord },
        ).allowed;
    }

    return false;
}
