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
    ORDER_PRODUCTION_CUT_ORDER_CUTTING: "order.production.cut_order_cutting",
    ORDER_STATUS_CUTTING: "order.status.cutting",
    ORDER_STATUS_PULLING: "order.status.pulling",
    ORDER_STATUS_STOCK_READY: "order.status.stock_ready",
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
    COMPLAINT_CREATED: "complaint.created",
    COMPLAINT_UPDATED: "complaint.updated",
    COMPLAINT_INVESTIGATING: "complaint.investigating",
    COMPLAINT_INFORMED: "complaint.informed",
    COMPLAINT_RETURNED_TO_REVIEW: "complaint.returned_to_review",
    COMPLAINT_PROCESSING: "complaint.processing",
    COMPLAINT_RESOLVED: "complaint.resolved",
    COMPLAINT_CANCELLED: "complaint.cancelled",
} as const;

export type NotificationEventCode = typeof NOTIFICATION_EVENT_CODES[keyof typeof NOTIFICATION_EVENT_CODES];

export function isHardProductionAudience(eventCode: string | null | undefined) {
    return eventCode === NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK
        || eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED
        || eventCode === NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CUTTING;
}

export interface NotificationCatalogItem {
    code: NotificationEventCode;
    group: "order" | "delivery" | "payment" | "complaint";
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
        description: "Gửi khi đơn được mở lại về trạng thái Đã tạo.",
        fallbackDescription: "Đơn hàng đã chuyển sang trạng thái Đã tạo.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK,
        group: "order",
        label: "Trạng thái: Chưa có hàng",
        description: "Gửi khi đơn chuyển sang Chưa có hàng, chỉ cho Sales đã tạo đơn và còn quyền xem đơn.",
        fallbackDescription: "Đơn hàng đang chưa có hàng và cần lập lệnh cắt.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED,
        group: "order",
        label: "Lệnh cắt (Chờ kéo hàng)",
        description: "Gửi khi lập hoặc đổi hướng lệnh cắt sang Đang kéo, chỉ cho Thu Mua có quyền xác nhận kéo hàng.",
        fallbackDescription: "Có lệnh cắt cần Thu Mua xác nhận đã đặt NCC và chuyển đang kéo.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CUTTING,
        group: "order",
        label: "Lệnh cắt (Chờ cắt)",
        description: "Gửi khi lập hoặc đổi hướng lệnh cắt sang Đang cắt, chỉ cho Điều phối có quyền xác nhận đang cắt.",
        fallbackDescription: "Có lệnh cắt cần Điều phối xác nhận đang cắt.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CUTTING,
        group: "order",
        label: "Trạng thái: Đang cắt",
        description: "Gửi khi Điều phối bắt đầu cắt hoặc Sales chuyển đơn từ Đang kéo sang Đang cắt.",
        fallbackDescription: "Đơn hàng đang được cắt.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PULLING,
        group: "order",
        label: "Trạng thái: Đang kéo",
        description: "Gửi khi Thu Mua xác nhận đã đặt NCC (hoặc Sales chuyển sang Đang kéo) cho Kho tiếp nhận chụp ảnh nhập kho.",
        fallbackDescription: "Đơn hàng đang được kéo về kho, chờ Kho chụp ảnh xác nhận đã có hàng.",
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_STATUS_STOCK_READY,
        group: "order",
        label: "Trạng thái: Đã có hàng",
        description: "Gửi khi Điều phối cắt xong hoặc Kho chụp ảnh xác nhận nhập kho, sẵn sàng bắt đầu soạn.",
        fallbackDescription: "Đơn hàng đã có đủ hàng, sẵn sàng bắt đầu soạn.",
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
        description: "Gửi khi đơn đã soạn xong (hoặc huỷ giao hàng quay về Đã soạn) và sẵn sàng điều phối giao.",
        fallbackDescription: "Đơn hàng đang ở trạng thái Đã soạn.",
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
        description: "Gửi khi địa chỉ giao hàng, ghi chú điều phối hoặc thông tin xe thay đổi.",
        fallbackDescription: "Thông tin giao hàng của đơn đã thay đổi.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_INFO
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
        group: "delivery",
        label: "Phân công người giao hàng",
        description: "Gửi khi đơn chưa có người giao được gán cho một nhân viên giao hàng.",
        fallbackDescription: "Đơn hàng đã được phân công người giao.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
        group: "delivery",
        label: "Bỏ phân công người giao hàng",
        description: "Gửi khi người giao hàng hiện tại được gỡ khỏi đơn.",
        fallbackDescription: "Đơn hàng đã được bỏ phân công người giao.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED,
        group: "delivery",
        label: "Đổi người giao hàng",
        description: "Gửi khi đơn được chuyển từ người giao hàng này sang người giao hàng khác.",
        fallbackDescription: "Người giao hàng của đơn đã thay đổi.",
        typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON
    },

    // ============================================== group payment ==============================================
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL,
        group: "payment",
        label: "Thanh toán: Chờ duyệt",
        description: "Gửi khi thanh toán được chuyển sang trạng thái chờ duyệt.",
        fallbackDescription: "Đơn hàng có thanh toán đang chờ duyệt.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID,
        group: "payment",
        label: "Thanh toán: Đã thanh toán",
        description: "Gửi khi thanh toán của đơn được xác nhận hoàn tất.",
        fallbackDescription: "Đơn hàng đã được xác nhận thanh toán.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_CASH,
        group: "payment",
        label: "Thanh toán: Tiền mặt",
        description: "Gửi khi đơn chuyển sang hình thức thu tiền mặt.",
        fallbackDescription: "Đơn hàng đã chuyển sang thanh toán tiền mặt.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAY_LATER,
        group: "payment",
        label: "Thanh toán: Thanh toán sau",
        description: "Gửi khi đơn chuyển sang trạng thái thanh toán sau.",
        fallbackDescription: "Đơn hàng đã chuyển sang thanh toán sau.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_NOT_CONFIRMED,
        group: "payment",
        label: "Thanh toán: Chưa thanh toán",
        description: "Gửi khi trạng thái thanh toán được đặt về chưa xác nhận.",
        fallbackDescription: "Trạng thái thanh toán của đơn là chưa thanh toán.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_DEBT,
        group: "payment",
        label: "Thanh toán: Công nợ",
        description: "Gửi khi đơn được ghi nhận vào công nợ.",
        fallbackDescription: "Đơn hàng đã chuyển sang công nợ.",
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS
    },
    {
        code: NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
        group: "payment",
        label: "Hoạt động thanh toán",
        description: "Gửi khi hệ thống ghi nhận biến động thanh toán tự động, cần đối soát hoặc lỗi tạo mã QR.",
        fallbackDescription: "Đơn hàng có hoạt động thanh toán mới.",
        typeNotification: TypeNotification.PAYMENT_ACTIVITY
    },

    // ============================================== group complaint ==============================================
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_CREATED,
        group: "complaint",
        label: "Khiếu nại mới",
        description: "Gửi khi Sales tạo phiếu khiếu nại mới trên đơn đã giao.",
        fallbackDescription: "Có phiếu khiếu nại mới chờ Kho tiếp nhận.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_UPDATED,
        group: "complaint",
        label: "Cập nhật phiếu khiếu nại",
        description: "Gửi khi Sales cập nhật ghi chú hoặc ảnh trên phiếu khiếu nại đang xử lý (gửi cho Kho).",
        fallbackDescription: "Sales đã cập nhật thông tin phiếu khiếu nại.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_INVESTIGATING,
        group: "complaint",
        label: "Khiếu nại: Đang kiểm tra",
        description: "Gửi khi Kho tiếp nhận kiểm tra phiếu khiếu nại (gửi cho Sales tạo đơn).",
        fallbackDescription: "Kho đã tiếp nhận và đang kiểm tra khiếu nại.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_INFORMED,
        group: "complaint",
        label: "Khiếu nại: Đã thông tin",
        description: "Gửi khi Kho chốt kết luận không giao lại (sai / không bù / không đổi, gửi cho Sales tạo đơn).",
        fallbackDescription: "Kho đã phản hồi kết luận kiểm tra khiếu nại.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_RETURNED_TO_REVIEW,
        group: "complaint",
        label: "Khiếu nại: Chuyển lại kiểm tra",
        description: "Gửi khi Sales phản hồi lại và yêu cầu kiểm tra lại phiếu khiếu nại (gửi cho Kho).",
        fallbackDescription: "Sales đã chuyển lại phiếu khiếu nại để Kho kiểm tra.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_PROCESSING,
        group: "complaint",
        label: "Khiếu nại: Giao bù / đổi hàng",
        description: "Gửi khi Kho chốt bù/đổi và sinh đơn KN ở trạng thái Đã soạn (gửi cho Sales, Điều phối và Giao hàng).",
        fallbackDescription: "Đã xác nhận bù/đổi hàng, cần điều phối và giao đơn KN.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_RESOLVED,
        group: "complaint",
        label: "Khiếu nại: Đã xử lý",
        description: "Gửi khi phiếu khiếu nại hoàn tất (Sales đóng hoặc đơn KN giao thành công).",
        fallbackDescription: "Phiếu khiếu nại đã được xử lý xong.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
    {
        code: NOTIFICATION_EVENT_CODES.COMPLAINT_CANCELLED,
        group: "complaint",
        label: "Khiếu nại: Đã huỷ",
        description: "Gửi khi phiếu khiếu nại bị huỷ (và cảnh báo Điều phối/Giao hàng nếu có đơn KN đi kèm).",
        fallbackDescription: "Phiếu khiếu nại đã bị huỷ.",
        typeNotification: TypeNotification.COMPLAINT_ACTIVITY
    },
];

export const NOTIFICATION_GROUP_LABELS: Record<NotificationCatalogItem["group"], string> = {
    order: "Đơn hàng & Tiến độ",
    delivery: "Giao nhận",
    payment: "Thanh toán",
    complaint: "Khiếu nại",
};

export const ORDER_STATUS_EVENT_CODES: Record<OrderStatus, NotificationEventCode> = {
    [OrderStatus.CREATED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
    [OrderStatus.NO_STOCK]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK,
    [OrderStatus.CUT_ORDER_CREATED]: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED,
    [OrderStatus.CUTTING]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CUTTING,
    [OrderStatus.PULLING]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PULLING,
    [OrderStatus.STOCK_READY]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_STOCK_READY,
    [OrderStatus.PREPARING]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING,
    [OrderStatus.PREPARED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED,
    [OrderStatus.DELIVERING]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
    [OrderStatus.DELIVERED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
    [OrderStatus.CANCELLED]: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED,
};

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
        permissionCodes: [PERMISSIONS.PRODUCTION.START_PULLING],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CUTTING,
        permissionCodes: [PERMISSIONS.PRODUCTION.START_CUTTING],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CUTTING,
        permissionCodes: [PERMISSIONS.PRODUCTION.FINISH_CUTTING, PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PULLING,
        permissionCodes: [PERMISSIONS.PRODUCTION.UPLOAD_RECEIPT, PERMISSIONS.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_STOCK_READY,
        permissionCodes: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.ORDER.UPDATE_DELIVERY],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CANCELLED,
        permissionCodes: [PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.PRODUCTION.VIEW],
        enabled: true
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

    // ============================================== complaint ==============================================
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_CREATED,
        permissionCodes: [PERMISSIONS.COMPLAINT.REVIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_UPDATED,
        permissionCodes: [PERMISSIONS.COMPLAINT.REVIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_INVESTIGATING,
        permissionCodes: [PERMISSIONS.COMPLAINT.VIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_INFORMED,
        permissionCodes: [PERMISSIONS.COMPLAINT.VIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_RETURNED_TO_REVIEW,
        permissionCodes: [PERMISSIONS.COMPLAINT.REVIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_PROCESSING,
        permissionCodes: [PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.UPDATE_DELIVERY, PERMISSIONS.COMPLAINT.VIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_RESOLVED,
        permissionCodes: [PERMISSIONS.COMPLAINT.VIEW, PERMISSIONS.COMPLAINT.REVIEW],
        enabled: true
    },
    {
        eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_CANCELLED,
        permissionCodes: [PERMISSIONS.COMPLAINT.VIEW, PERMISSIONS.COMPLAINT.REVIEW, PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.UPDATE_DELIVERY],
        enabled: true
    },
];
