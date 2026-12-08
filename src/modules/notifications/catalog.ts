import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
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
    ORDER_PRODUCTION_CUT_ORDER_CREATED: "order.production.cut_order_created",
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
    PAYMENT_ACTIVITY: "payment.activity",
    ORDER_DELETED: "order.deleted",
} as const;

export type NotificationEventCode = typeof NOTIFICATION_EVENT_CODES[keyof typeof NOTIFICATION_EVENT_CODES];

export function isHardProductionAudience(eventCode: string | null | undefined) {
    return eventCode === NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK
        || eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED;
}

export interface NotificationCatalogItem {
    code: NotificationEventCode;
    group: "order" | "delivery" | "payment";
    label: string;
    /** Giải thích điều kiện phát event trên màn hình cấu hình. */
    description: string;
    /** Nội dung an toàn khi notification cũ không có đủ snapshot để dựng câu động. */
    fallbackDescription: string;
    typeNotification: TypeNotification;
}

/**
 * Registry tĩnh cho validation, grouping, settings và fallback presentation.
 * Nội dung notification có dữ liệu thực tế được dựng riêng trong presentation.ts.
 */
export const NOTIFICATION_EVENT_CATALOG: NotificationCatalogItem[] = [
    // ============================================== group order ==============================================
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
        group: "order",
        label: "Tạo đơn hàng",
        description: "Gửi khi một đơn hàng mới được tạo.",
        fallbackDescription: "Đơn hàng mới đã được tạo.",
        typeNotification: TypeNotification.CREATE_ORDER
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED,
        group: "order",
        label: "Cập nhật thông tin cơ bản",
        description: "Gửi khi tên khách, loại đơn, hình thức giao, giá trị đơn hoặc ghi chú bán hàng thay đổi.",
        fallbackDescription: "Thông tin cơ bản của đơn hàng đã thay đổi.",
        typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
        group: "order",
        label: "Trạng thái: Đã tạo",
        description: "Gửi khi đơn được chuyển về trạng thái Đã tạo.",
        fallbackDescription: "Đơn hàng đã chuyển sang trạng thái Đã tạo.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK,
        group: "order",
        label: "Trạng thái: Thiếu hàng",
        description: "Gửi khi đơn chuyển sang Thiếu hàng, chỉ cho Sales đã tạo đơn và còn quyền xem đơn. Không thể đổi đối tượng bằng quy tắc quyền.",
        fallbackDescription: "Đơn hàng đang thiếu hàng và cần được xử lý.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED,
        group: "order",
        label: "Đã lên lệnh cắt",
        description: "Gửi khi lập lệnh cắt, chỉ cho Thu Mua có quyền xem và xác nhận đặt nhà cung cấp cho hồ sơ. Không thể đổi đối tượng bằng quy tắc quyền.",
        fallbackDescription: "Có lệnh cắt mới cần Thu Mua xử lý.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING,
        group: "order",
        label: "Trạng thái: Đang soạn",
        description: "Gửi khi nhân viên bắt đầu soạn hàng cho đơn.",
        fallbackDescription: "Đơn hàng đã bắt đầu được soạn.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED,
        group: "order",
        label: "Trạng thái: Đã soạn",
        description: "Gửi khi đơn đã soạn xong và sẵn sàng cho bước tiếp theo.",
        fallbackDescription: "Đơn hàng đã được soạn xong.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELETED,
        group: "order",
        label: "Xóa đơn hàng",
        description: "Gửi khi một đơn hàng bị xóa khỏi hệ thống.",
        fallbackDescription: "Đơn hàng đã bị xóa.",
        typeNotification: TypeNotification.DELETE_ORDER
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED,
        group: "order",
        label: "Trạng thái: Đã hủy",
        description: "Gửi khi đơn được chuyển sang trạng thái Đã hủy.",
        fallbackDescription: "Đơn hàng đã bị hủy.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },

    // ============================================== group delivery ==============================================
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
        group: "delivery",
        label: "Trạng thái: Đang giao",
        description: "Gửi khi đơn bắt đầu được giao cho khách hàng.",
        fallbackDescription: "Đơn hàng đang được giao.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
        group: "delivery",
        label: "Trạng thái: Đã giao",
        description: "Gửi khi đơn được xác nhận giao thành công.",
        fallbackDescription: "Đơn hàng đã được giao thành công.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
        group: "delivery",
        label: "Cập nhật thông tin giao hàng",
        description: "Gửi khi địa chỉ giao, phương tiện hoặc ghi chú điều phối thay đổi.",
        fallbackDescription: "Thông tin giao hàng của đơn đã thay đổi.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_INFO
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
        group: "delivery",
        label: "Gán người giao hàng",
        description: "Gửi khi đơn được gán cho một người giao hàng.",
        fallbackDescription: "Đơn hàng đã được gán người giao.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
        group: "delivery",
        label: "Hủy gán người giao hàng",
        description: "Gửi khi người giao hiện tại được gỡ khỏi đơn.",
        fallbackDescription: "Người giao đã được gỡ khỏi đơn hàng.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED,
        group: "delivery",
        label: "Đổi người giao hàng",
        description: "Gửi khi đơn được chuyển từ người giao cũ sang người giao mới.",
        fallbackDescription: "Người giao của đơn hàng đã thay đổi.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON
    },

    // ============================================== group payment ==============================================
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_CASH,
        group: "payment",
        label: "Thanh toán: Tiền mặt",
        description: "Gửi khi phương thức thanh toán của đơn chuyển sang Tiền mặt.",
        fallbackDescription: "Đơn hàng đã chuyển sang thanh toán bằng tiền mặt.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID,
        group: "payment",
        label: "Thanh toán: Đã thanh toán",
        description: "Gửi khi thanh toán của đơn được xác nhận thành công.",
        fallbackDescription: "Thanh toán của đơn hàng đã được xác nhận.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAY_LATER,
        group: "payment",
        label: "Thanh toán: Trả sau",
        description: "Gửi khi trạng thái thanh toán của đơn chuyển sang Trả sau.",
        fallbackDescription: "Đơn hàng đã chuyển sang hình thức trả sau.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_NOT_CONFIRMED,
        group: "payment",
        label: "Thanh toán: Chưa xác nhận",
        description: "Gửi khi thanh toán của đơn chuyển sang Chưa xác nhận.",
        fallbackDescription: "Thanh toán của đơn hàng chưa được xác nhận.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_DEBT,
        group: "payment",
        label: "Thanh toán: Công nợ",
        description: "Gửi khi trạng thái thanh toán của đơn chuyển sang Công nợ.",
        fallbackDescription: "Đơn hàng đã được ghi nhận công nợ.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL,
        group: "payment",
        label: "Thanh toán: Chờ duyệt",
        description: "Gửi khi một khoản thanh toán cần kế toán kiểm tra và phê duyệt.",
        fallbackDescription: "Thanh toán đang chờ kế toán phê duyệt.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
        group: "payment",
        label: "Hoạt động thanh toán",
        description: "Gửi khi có giao dịch, chứng từ hoặc thao tác thanh toán cần theo dõi/đối soát.",
        fallbackDescription: "Có hoạt động thanh toán cần được theo dõi.",
        typeNotification: TypeNotification.PAYMENT_ACTIVITY
    },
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
    permissionCodes: string[];
    enabled: boolean;
}

/**
 * Rule mặc định tạo một policy cho mỗi event.
 * Mỗi tập permission dùng logic OR; actor tạo event được loại trừ theo default của database.
 */
export const DEFAULT_NOTIFICATION_RULES: DefaultNotificationRule[] = [
    // ============================================== order ==============================================
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
        permissionCodes: [PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.UPDATE_DELIVERY],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: false
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.ORDER.UPDATE_DELIVERY],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED,
        permissionCodes: [PERMISSIONS.PRODUCTION.CONFIRM_SUPPLIER_ORDER],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: false
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: false
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: false
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: false
    },

    // ============================================== delivery ==============================================
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
        permissionCodes: [PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
        permissionCodes: [PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED,
        permissionCodes: [PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },

    // ============================================== payment ==============================================
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL,
        permissionCodes: [PERMISSIONS.PAYMENT.APPROVE],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID,
        permissionCodes: [PERMISSIONS.PAYMENT.APPROVE, PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_CASH,
        permissionCodes: [PERMISSIONS.PAYMENT.APPROVE],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAY_LATER,
        permissionCodes: [PERMISSIONS.PAYMENT.VIEW],
        enabled: false
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_NOT_CONFIRMED,
        permissionCodes: [PERMISSIONS.PAYMENT.VIEW],
        enabled: false
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_DEBT,
        permissionCodes: [PERMISSIONS.PAYMENT.VIEW],
        enabled: false
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
        permissionCodes: [PERMISSIONS.PAYMENT.TRANSACTION_VIEW, PERMISSIONS.PAYMENT.VIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELETED,
        permissionCodes: [PERMISSIONS.ORDER.UPDATE_INFOR],
        enabled: true
    },
];
