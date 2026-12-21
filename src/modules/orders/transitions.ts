import {
    OrderStatus,
    OrderType,
    OrderDelivery,
    PaymentStatus,
    PhotoType,
    TypeNotification
} from "@prisma/client";
import { Clock, Ban, CheckCircle, AlertTriangle } from "lucide-react";
import { PERMISSIONS } from "@/permissions/registry";
import { OrderFilterParams } from "./types";

type TransitionRule = {
    requiredPermissions: string[];
    allowedStatuses: OrderStatus[];
};

const TRANSITION_PERMISSION: Record<OrderStatus, TransitionRule[]> = {
    [OrderStatus.CREATED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR],
            allowedStatuses: [OrderStatus.PREPARING, OrderStatus.NO_STOCK],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY],
            allowedStatuses: [OrderStatus.PREPARING, OrderStatus.NO_STOCK],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.NO_STOCK]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.CUT_ORDER_CREATED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.SUPPLIER_ORDERED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.PULLING]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.WAREHOUSE_RECEIVED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.STOCK_READY]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR],
            allowedStatuses: [OrderStatus.PREPARING],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY],
            allowedStatuses: [OrderStatus.PREPARING],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.PREPARING]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR],
            allowedStatuses: [OrderStatus.PREPARED, OrderStatus.NO_STOCK],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY],
            allowedStatuses: [OrderStatus.PREPARED, OrderStatus.NO_STOCK],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.PREPARED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY],
            allowedStatuses: [OrderStatus.DELIVERING, OrderStatus.NO_STOCK],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.DELIVERING]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY],
            allowedStatuses: [OrderStatus.DELIVERED, OrderStatus.PREPARED],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.CANCEL],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.DELIVERED]: [],
    [OrderStatus.CANCELLED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.CREATE],
            allowedStatuses: [OrderStatus.CREATED],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.REOPEN],
            allowedStatuses: [OrderStatus.CREATED],
        },
    ],
};

/**
 * Lấy danh sách các trạng thái có thể chuyển tới qua luồng chuyển trạng thái đơn
 * dựa trên quyền của người dùng. (Các bước trong nhánh sản xuất dùng quyền production:* riêng).
 */
export function getAllowedTransitions(
    currentStatus: OrderStatus,
    orderDelivery: OrderDelivery,
    permissions: string[]
): OrderStatus[] {
    const rules = TRANSITION_PERMISSION[currentStatus];
    if (!rules || rules.length === 0) return [];

    const allowedTransitions: OrderStatus[] = [];

    for (const rule of rules) {
        const hasAllPermissions = rule.requiredPermissions.every(
            (requiredPerm) => permissions.includes(requiredPerm)
        );

        if (hasAllPermissions) {
            allowedTransitions.push(...rule.allowedStatuses);
        }
    }

    const deduplicated = [...new Set(allowedTransitions)];
    if (
        currentStatus === OrderStatus.PREPARED &&
        orderDelivery === OrderDelivery.SELF_PICKUP &&
        deduplicated.includes(OrderStatus.DELIVERING)
    ) {
        return deduplicated.map((status) =>
            status === OrderStatus.DELIVERING ? OrderStatus.DELIVERED : status
        );
    }
    return deduplicated;
}

/** Structural candidates for non-production status transitions; authorization is resolved by the server policy. */
export function getPotentialTransitions(currentStatus: OrderStatus, orderDelivery: OrderDelivery): OrderStatus[] {
    const candidates = [...new Set((TRANSITION_PERMISSION[currentStatus] ?? []).flatMap((rule) => rule.allowedStatuses))];
    if (currentStatus === OrderStatus.PREPARED && orderDelivery === OrderDelivery.SELF_PICKUP) {
        return [...new Set(candidates.map((status) => status === OrderStatus.DELIVERING ? OrderStatus.DELIVERED : status))];
    }
    return candidates;
}

export function isValidTransition(
    currentStatus: OrderStatus,
    nextStatus: OrderStatus,
    orderDelivery: OrderDelivery,
    permissions: string[]
): boolean {
    const allowed = getAllowedTransitions(currentStatus, orderDelivery, permissions);
    return allowed.includes(nextStatus);
}

/**
 * Thứ tự chuẩn hiển thị 12 trạng thái đơn hàng trên toàn hệ thống.
 */
export const ALL_ORDER_STATUSES: readonly OrderStatus[] = [
    OrderStatus.CREATED,
    OrderStatus.NO_STOCK,
    OrderStatus.CUT_ORDER_CREATED,
    OrderStatus.SUPPLIER_ORDERED,
    OrderStatus.PULLING,
    OrderStatus.WAREHOUSE_RECEIVED,
    OrderStatus.STOCK_READY,
    OrderStatus.PREPARING,
    OrderStatus.PREPARED,
    OrderStatus.DELIVERING,
    OrderStatus.DELIVERED,
    OrderStatus.CANCELLED,
] as const;

/**
 * Nguồn chuẩn duy nhất cho nhãn hiển thị tiếng Việt của 12 trạng thái đơn hàng nội bộ.
 */
export const STATUS_LABELS: Record<OrderStatus, string> = {
    [OrderStatus.CREATED]: "Đã tạo",
    [OrderStatus.NO_STOCK]: "Chưa có hàng",
    [OrderStatus.CUT_ORDER_CREATED]: "Lệnh cắt",
    [OrderStatus.SUPPLIER_ORDERED]: "Đã đặt NCC",
    [OrderStatus.PULLING]: "Đang kéo",
    [OrderStatus.WAREHOUSE_RECEIVED]: "Đã nhập kho",
    [OrderStatus.STOCK_READY]: "Đã có hàng",
    [OrderStatus.PREPARING]: "Đang soạn",
    [OrderStatus.PREPARED]: "Đã soạn",
    [OrderStatus.DELIVERING]: "Đang giao",
    [OrderStatus.DELIVERED]: "Đã giao",
    [OrderStatus.CANCELLED]: "Đã hủy",
};

/**
 * Nhãn trạng thái thân thiện dành riêng cho trang Tracking công khai của khách hàng.
 * Toàn bộ các bước chuẩn bị nội bộ được gom thành "Đang chuẩn bị hàng".
 */
export const PUBLIC_TRACKING_STATUS_LABELS: Record<OrderStatus, string> = {
    [OrderStatus.CREATED]: "Đã tiếp nhận đơn",
    [OrderStatus.NO_STOCK]: "Đang chuẩn bị hàng",
    [OrderStatus.CUT_ORDER_CREATED]: "Đang chuẩn bị hàng",
    [OrderStatus.SUPPLIER_ORDERED]: "Đang chuẩn bị hàng",
    [OrderStatus.PULLING]: "Đang chuẩn bị hàng",
    [OrderStatus.WAREHOUSE_RECEIVED]: "Đang chuẩn bị hàng",
    [OrderStatus.STOCK_READY]: "Đang chuẩn bị hàng",
    [OrderStatus.PREPARING]: "Đang chuẩn bị hàng",
    [OrderStatus.PREPARED]: "Đã soạn xong",
    [OrderStatus.DELIVERING]: "Đang giao hàng",
    [OrderStatus.DELIVERED]: "Đã giao thành công",
    [OrderStatus.CANCELLED]: "Đơn hàng đã hủy",
};

/**
 * Mã màu nền Badge UI cho cả 12 trạng thái đơn hàng.
 */
export const STATUS_COLORS: Record<OrderStatus, string> = {
    [OrderStatus.CREATED]: "var(--color-status-created-bg, #29B6F6)",
    [OrderStatus.NO_STOCK]: "var(--color-status-no-stock-bg, #E57373)",
    [OrderStatus.CUT_ORDER_CREATED]: "var(--color-status-cut-order-bg, #FFD54F)",
    [OrderStatus.SUPPLIER_ORDERED]: "var(--color-status-supplier-bg, #FFB74D)",
    [OrderStatus.PULLING]: "var(--color-status-pulling-bg, #4DD0E1)",
    [OrderStatus.WAREHOUSE_RECEIVED]: "var(--color-status-warehouse-bg, #7986CB)",
    [OrderStatus.STOCK_READY]: "var(--color-status-stock-ready-bg, #AED581)",
    [OrderStatus.PREPARING]: "var(--color-status-preparing-bg, #FFA726)",
    [OrderStatus.PREPARED]: "var(--color-status-prepared-bg, #BA68C8)",
    [OrderStatus.DELIVERING]: "var(--color-status-delivering-bg, #26C6DA)",
    [OrderStatus.DELIVERED]: "var(--color-status-delivered-bg, #81C784)",
    [OrderStatus.CANCELLED]: "var(--color-status-cancelled-bg, #90A4AE)",
};

export const STATUS_TEXT_COLORS: Record<OrderStatus, string> = {
    [OrderStatus.CREATED]: "var(--color-text-created-text, #005F87)",
    [OrderStatus.NO_STOCK]: "var(--color-text-no-stock-text, #B71C1C)",
    [OrderStatus.CUT_ORDER_CREATED]: "var(--color-text-cut-order-text, #6D4C00)",
    [OrderStatus.SUPPLIER_ORDERED]: "var(--color-text-supplier-text, #8D3B00)",
    [OrderStatus.PULLING]: "var(--color-text-pulling-text, #005662)",
    [OrderStatus.WAREHOUSE_RECEIVED]: "var(--color-text-warehouse-text, #1A237E)",
    [OrderStatus.STOCK_READY]: "var(--color-text-stock-ready-text, #33691E)",
    [OrderStatus.PREPARING]: "var(--color-text-preparing-text, #E65100)",
    [OrderStatus.PREPARED]: "var(--color-text-prepared-text, #4A148C)",
    [OrderStatus.DELIVERING]: "var(--color-text-delivering-text, #006064)",
    [OrderStatus.DELIVERED]: "var(--color-text-delivered-text, #1B5E20)",
    [OrderStatus.CANCELLED]: "var(--color-text-cancelled-text, #37474F)",
};

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
    URGENT: "⚡ Gấp(2h)",
    NORMAL4: "📦 (4h)",
    NORMAL6: "📦 (8h)",
    NORMAL8: "📦 (3N)",
};

export const ORDER_TYPE_DETAIL_LABELS: Record<OrderType, string> = {
    URGENT: "⚡ Gấp (2h)",
    NORMAL4: "📦 Khổ chuẩn (4h)",
    NORMAL6: "📦 Khổ chuẩn (8h)",
    NORMAL8: "📦 Khổ cắt (3 Ngày)",
};

export const ORDER_DELIVERY_LABELS: Record<OrderDelivery, string> = {
    SELF_PICKUP: "🏠 Khách lấy",
    DELIVERY: "🚚 Vận chuyển",
};

export const ORDER_DELIVERY_TEXT_LABELS: Record<OrderDelivery, string> = {
    SELF_PICKUP: "Khách lấy",
    DELIVERY: "Vận chuyển",
};

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
    CASH: "💰 Tiền mặt",
    PAID: "✅ Đã thanh toán",
    PAY_LATER: "⏳ Thanh toán sau",
    NOT_CONFIRMED: "❌ Chưa thanh toán",
    DEBT: "📉 Công nợ",
    AWAIT_APPROVAL: "⏳ Chờ duyệt thanh toán",
};

export const PAYMENT_COLORS: Record<PaymentStatus, string> = {
    CASH: "var(--color-primary)",
    PAID: "var(--color-success)",
    PAY_LATER: "var(--color-warning)",
    NOT_CONFIRMED: "var(--color-muted)",
    DEBT: "var(--color-danger)",
    AWAIT_APPROVAL: "var(--color-rose)",
};

export const PHOTO_TYPE_LABELS: Record<PhotoType, string> = {
    [PhotoType.BEFORE_DELIVERY]: "Ảnh trước khi giao hàng",
    [PhotoType.AFTER_DELIVERY]: "Ảnh sau khi giao hàng",
    [PhotoType.RECEIPT]: "Ảnh chụp biên nhận",
    [PhotoType.CONFIRM_RECEIPT_PAYMENT]: "Ảnh xác nhận thanh toán",
};

export const TYPENOTIFICATION_LABELS: Record<TypeNotification, string> = {
    [TypeNotification.CREATE_ORDER]: "Tạo đơn hàng",
    [TypeNotification.UPDATE_ORDER_BASIC_INFO]: "Cập nhật thông tin cơ bản",
    [TypeNotification.UPDATE_ORDER_STATUS]: "Cập nhật trạng thái đơn hàng",
    [TypeNotification.UPDATE_DELIVERY_PERSON]: "Cập nhật người giao hàng",
    [TypeNotification.UPDATE_DELIVERY_INFO]: "Cập nhật thông tin giao hàng",
    [TypeNotification.UPDATE_PAYMENT_STATUS]: "Cập nhật trạng thái thanh toán",
    [TypeNotification.DELETE_ORDER]: "Xóa đơn",
    [TypeNotification.PAYMENT_ACTIVITY]: "Hoạt động thanh toán",
};

type TaskStatusType = NonNullable<OrderFilterParams['taskStatus']>;
export const TASK_STATUS_LABELS: Record<TaskStatusType, string> = {
    action_needed: "Đang xử lý",
    completed: "Đã kết thúc",
    unpaid: "Chưa thanh toán",
    paid: "Đã thanh toán",
};

type OwnByMeType = NonNullable<OrderFilterParams["ownByMe"]>;
export const OWN_BY_ME_LABELS: Record<OwnByMeType, string> = {
    own: "Đơn của tôi",
    notassigned: "Không phải của tôi",
};

type SlaStatusType = NonNullable<OrderFilterParams['sla']>;
export const SLA_STATUS_LABELS: Record<SlaStatusType, string> = {
    late: "⚠ Trễ hạn",
    on_time: "✓ Đúng hạn",
};

/**
 * Lấy chỉ báo SLA dựa trên thời hạn bàn giao và trạng thái hiện tại của đơn hàng.
 * Đồng bộ nhất quán giữa bảng danh sách đơn và màn chi tiết đơn (X8):
 * đơn Đã hủy hiển thị "Đã hủy · dừng theo dõi hạn" thay vì báo đã hoàn thành.
 */
export function getSlaIndicator(deadline: Date, status: OrderStatus) {
    if (status === OrderStatus.CANCELLED) {
        return {
            text: "Đã hủy · dừng theo dõi hạn",
            color: "var(--color-muted, #52677d)",
            icon: Ban,
            fontWeight: 500,
        };
    }

    if (status === OrderStatus.DELIVERED) {
        return {
            text: "✅ Đã hoàn thành",
            color: "var(--color-success)",
            icon: CheckCircle,
            fontWeight: 400,
        };
    }

    const now = new Date();
    const diff = deadline.getTime() - now.getTime();

    if (diff < 0) {
        return {
            text: "⚠ Đã trễ",
            color: "var(--color-danger)",
            icon: Ban,
            fontWeight: 900,
        };
    }

    if (diff < 1 * 60 * 60 * 1000) {
        return {
            text: "⏳ Sắp trễ (Dưới 1h)",
            color: "var(--color-warning)",
            icon: AlertTriangle,
            fontWeight: 700,
        };
    }

    return {
        text: "⏳ Trong thời hạn",
        color: "#2563eb",
        icon: Clock,
        fontWeight: 500,
    };
}

/**
 * Chỉ báo SLA kèm mã variant dành cho màn chi tiết đơn hàng (X8).
 */
export function getOrderDetailSlaIndicator(deadline: Date, status: OrderStatus) {
    if (status === OrderStatus.CANCELLED) {
        return {
            text: "Đã hủy · dừng theo dõi hạn",
            color: "var(--color-muted, #52677d)",
            icon: Ban,
            fontWeight: 500,
            variant: "cancelled" as const,
        };
    }

    if (status === OrderStatus.DELIVERED) {
        return {
            text: "✅ Đã hoàn thành",
            color: "var(--color-success)",
            icon: CheckCircle,
            fontWeight: 400,
            variant: "done" as const,
        };
    }

    const base = getSlaIndicator(deadline, status);
    const diff = deadline.getTime() - Date.now();
    const variant = diff < 0 ? ("late" as const) : diff < 60 * 60 * 1000 ? ("soon" as const) : ("ontime" as const);
    return { ...base, variant };
}
