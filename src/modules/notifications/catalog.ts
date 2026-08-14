import { NotificationAudienceType, OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";

/**
 * Danh sách mã domain event ổn định dùng cho notification rule.
 * Mã event tách khỏi TypeNotification vì một loại thay đổi có thể có nhiều trạng thái đích.
 */
export const NOTIFICATION_EVENT_CODES = {
    ORDER_CREATED: "order.created",
    ORDER_BASIC_INFO_UPDATED: "order.basic_info.updated",
    ORDER_STATUS_CREATED: "order.status.created",
    ORDER_STATUS_NO_STOCK: "order.status.no_stock",
    ORDER_STATUS_PREPARING: "order.status.preparing",
    ORDER_STATUS_PREPARED: "order.status.prepared",
    ORDER_STATUS_DELIVERING: "order.status.delivering",
    ORDER_STATUS_DELIVERED: "order.status.delivered",
    ORDER_STATUS_CANCELLED: "order.status.cancelled",
    ORDER_DELIVERY_INFO_UPDATED: "order.delivery_info.updated",
    ORDER_DELIVERY_PERSON_ASSIGNED: "order.delivery_person.assigned",
    ORDER_DELIVERY_PERSON_UNASSIGNED: "order.delivery_person.unassigned",
    ORDER_DELIVERY_PERSON_REASSIGNED: "order.delivery_person.reassigned",
    ORDER_PAYMENT_CASH: "order.payment.cash",
    ORDER_PAYMENT_PAID: "order.payment.paid",
    ORDER_PAYMENT_PAY_LATER: "order.payment.pay_later",
    ORDER_PAYMENT_NOT_CONFIRMED: "order.payment.not_confirmed",
    ORDER_PAYMENT_DEBT: "order.payment.debt",
    ORDER_PAYMENT_AWAIT_APPROVAL: "order.payment.await_approval",
    ORDER_DELETED: "order.deleted",
} as const;

export type NotificationEventCode = typeof NOTIFICATION_EVENT_CODES[keyof typeof NOTIFICATION_EVENT_CODES];

export interface NotificationCatalogItem {
    code: NotificationEventCode;
    group: "order" | "delivery" | "payment";
    label: string;
    description: string;
    typeNotification: TypeNotification;
}

/**
 * Catalog phục vụ đồng thời cho backend validation và trang settings.
 * Thêm event mới phải khai báo tại đây để hệ thống có tên và mô tả thống nhất.
 */
export const NOTIFICATION_EVENT_CATALOG: NotificationCatalogItem[] = [
    { code: NOTIFICATION_EVENT_CODES.ORDER_CREATED, group: "order", label: "Tạo đơn hàng", description: "Khi một đơn hàng mới được tạo.", typeNotification: TypeNotification.CREATE_ORDER },
    { code: NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED, group: "order", label: "Cập nhật thông tin cơ bản", description: "Khi mã đơn, khách hàng, loại đơn hoặc ghi chú thay đổi.", typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO },
    { code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED, group: "order", label: "Trạng thái: Đã tạo", description: "Khi đơn được chuyển về trạng thái đã tạo.", typeNotification: TypeNotification.UPDATE_ORDER_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK, group: "order", label: "Trạng thái: Thiếu hàng", description: "Khi đơn được chuyển sang thiếu hàng.", typeNotification: TypeNotification.UPDATE_ORDER_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING, group: "order", label: "Trạng thái: Đang soạn", description: "Khi đơn bắt đầu được soạn.", typeNotification: TypeNotification.UPDATE_ORDER_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED, group: "order", label: "Trạng thái: Đã soạn", description: "Khi đơn đã soạn xong.", typeNotification: TypeNotification.UPDATE_ORDER_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING, group: "delivery", label: "Trạng thái: Đang giao", description: "Khi tài xế bắt đầu giao đơn.", typeNotification: TypeNotification.UPDATE_ORDER_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED, group: "delivery", label: "Trạng thái: Đã giao", description: "Khi đơn đã giao thành công.", typeNotification: TypeNotification.UPDATE_ORDER_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED, group: "order", label: "Trạng thái: Đã hủy", description: "Khi đơn bị hủy.", typeNotification: TypeNotification.UPDATE_ORDER_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED, group: "delivery", label: "Cập nhật thông tin giao hàng", description: "Khi địa chỉ, xe hoặc ghi chú điều phối thay đổi.", typeNotification: TypeNotification.UPDATE_DELIVERY_INFO },
    { code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED, group: "delivery", label: "Gán người giao hàng", description: "Khi đơn được gán cho một tài xế.", typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON },
    { code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED, group: "delivery", label: "Hủy gán người giao hàng", description: "Khi tài xế được gỡ khỏi đơn.", typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON },
    { code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED, group: "delivery", label: "Đổi người giao hàng", description: "Khi đơn được chuyển từ tài xế cũ sang tài xế mới.", typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON },
    { code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_CASH, group: "payment", label: "Thanh toán: Tiền mặt", description: "Khi thanh toán chuyển sang tiền mặt.", typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID, group: "payment", label: "Thanh toán: Đã thanh toán", description: "Khi thanh toán được xác nhận thành công.", typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAY_LATER, group: "payment", label: "Thanh toán: Trả sau", description: "Khi thanh toán chuyển sang trả sau.", typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_NOT_CONFIRMED, group: "payment", label: "Thanh toán: Chưa xác nhận", description: "Khi thanh toán chuyển sang chưa xác nhận.", typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_DEBT, group: "payment", label: "Thanh toán: Công nợ", description: "Khi thanh toán chuyển sang công nợ.", typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL, group: "payment", label: "Thanh toán: Chờ duyệt", description: "Khi có thanh toán đang chờ kế toán duyệt.", typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS },
    { code: NOTIFICATION_EVENT_CODES.ORDER_DELETED, group: "order", label: "Xóa đơn hàng", description: "Khi một đơn hàng bị xóa.", typeNotification: TypeNotification.DELETE_ORDER },
];

/**
 * Ánh xạ trạng thái đơn sang event code chi tiết.
 */
export const ORDER_STATUS_EVENT_CODES: Record<OrderStatus, NotificationEventCode> = {
    [OrderStatus.CREATED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
    [OrderStatus.NO_STOCK]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK,
    [OrderStatus.PREPARING]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING,
    [OrderStatus.PREPARED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED,
    [OrderStatus.DELIVERING]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
    [OrderStatus.DELIVERED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
    [OrderStatus.CANCELLED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED,
};

/**
 * Ánh xạ trạng thái thanh toán sang event code chi tiết.
 */
export const PAYMENT_STATUS_EVENT_CODES: Record<PaymentStatus, NotificationEventCode> = {
    [PaymentStatus.CASH]: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_CASH,
    [PaymentStatus.PAID]: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID,
    [PaymentStatus.PAY_LATER]: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAY_LATER,
    [PaymentStatus.NOT_CONFIRMED]: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_NOT_CONFIRMED,
    [PaymentStatus.DEBT]: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_DEBT,
    [PaymentStatus.AWAIT_APPROVAL]: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL,
};

export interface DefaultNotificationRule {
    eventCode: NotificationEventCode;
    audienceType: NotificationAudienceType;
    permissionCode: string;
    enabled: boolean;
    excludeActor: boolean;
}

/**
 * Rule mặc định mô phỏng hành vi hiện tại và tạo sẵn các dòng có thể bật trong settings.
 * Recipient liên quan trực tiếp vẫn phải có quyền xem chi tiết đơn hàng.
 */
export const DEFAULT_NOTIFICATION_RULES: DefaultNotificationRule[] = [
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.UPDATE_INFOR, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.UPDATE_INFOR, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING, audienceType: NotificationAudienceType.ORDER_CREATOR, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED, audienceType: NotificationAudienceType.ORDER_CREATOR, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED, audienceType: NotificationAudienceType.ORDER_CREATOR, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED, audienceType: NotificationAudienceType.CURRENT_DELIVERY_PERSON, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.UPDATE_INFOR, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED, audienceType: NotificationAudienceType.NEW_DELIVERY_PERSON, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.UPDATE_INFOR, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED, audienceType: NotificationAudienceType.OLD_DELIVERY_PERSON, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.UPDATE_INFOR, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED, audienceType: NotificationAudienceType.OLD_DELIVERY_PERSON, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED, audienceType: NotificationAudienceType.NEW_DELIVERY_PERSON, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.PAYMENT.APPROVE, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.PAYMENT.APPROVE, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID, audienceType: NotificationAudienceType.ORDER_CREATOR, permissionCode: PERMISSIONS.ORDER.VIEW_DETAIL, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_CASH, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.PAYMENT.APPROVE, enabled: true, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAY_LATER, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.PAYMENT.VIEW, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_NOT_CONFIRMED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.PAYMENT.VIEW, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_DEBT, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.PAYMENT.VIEW, enabled: false, excludeActor: true },
    { eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELETED, audienceType: NotificationAudienceType.ALL_ACTIVE_USERS, permissionCode: PERMISSIONS.ORDER.UPDATE_INFOR, enabled: true, excludeActor: true },
];
