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

/**
 * Mỗi TransitionRule định nghĩa:
 * - requiredPermissions: user phải có TẤT CẢ các quyền này mới được chuyển sang allowedStatuses
 * - allowedStatuses: danh sách trạng thái được phép chuyển tới nếu đủ quyền
 *
 * Ví dụ: chuyển CREATED -> PREPARING yêu cầu CẢ HAI quyền UPDATE_STATUS + UPDATE_INFOR
 */
type TransitionRule = {
    requiredPermissions: string[];
    allowedStatuses: OrderStatus[];
};

const TRANSITION_PERMISSION: Record<OrderStatus, TransitionRule[]> = {
    [OrderStatus.CREATED]: [
        {
            // Cần CẢ HAI quyền: UPDATE_STATUS + UPDATE_INFOR để chuyển sang PREPARING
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
    [OrderStatus.DELIVERED]: [
        // DELIVERED trạng thái cuối cùng
    ],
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
 * @description:
 * Lấy danh sách các trạng thái có thể chuyển tới từ trạng thái hiện tại của đơn hàng,
 * dựa trên danh sách Permission của người dùng.
 *
 * Mỗi TransitionRule yêu cầu user phải có TẤT CẢ các quyền trong `requiredPermissions`
 * thì mới được phép chuyển sang các trạng thái trong `allowedStatuses`.
 *
 * @param currentStatus Trạng thái hiện tại của đơn hàng
 * @param orderDelivery Hình thức giao hàng (SELF_PICKUP, DELIVERY)
 * @param permissions Danh sách quyền của người dùng
 * @returns Mảng các trạng thái hợp lệ tiếp theo (đã deduplicate)
 */
export function getAllowedTransitions(currentStatus: OrderStatus, orderDelivery: OrderDelivery, permissions: string[]): OrderStatus[] {
    const rules = TRANSITION_PERMISSION[currentStatus];
    if (!rules || rules.length === 0) return [];

    const allowedTransitions: OrderStatus[] = [];

    // loop rules (TRANSITION_PERMISSION) và kiểm tra  
    for (const rule of rules) {
        // User phải có TẤT CẢ các quyền trong requiredPermissions
        const hasAllPermissions = rule.requiredPermissions.every(
            (requiredPerm) => permissions.includes(requiredPerm)
        );

        if (hasAllPermissions) {
            allowedTransitions.push(...rule.allowedStatuses);
        }
    }

    const deduplicated = [...new Set(allowedTransitions)];
    // SELF_PICKUP bỏ qua bước DELIVERING về mặt cấu trúc, nhưng vẫn phải thỏa
    // đúng permission matrix của bước giao hàng.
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

/** Structural candidates only; authorization is resolved by the server policy. */
export function getPotentialTransitions(currentStatus: OrderStatus, orderDelivery: OrderDelivery): OrderStatus[] {
    const candidates = [...new Set((TRANSITION_PERMISSION[currentStatus] ?? []).flatMap((rule) => rule.allowedStatuses))];
    if (currentStatus === OrderStatus.PREPARED && orderDelivery === OrderDelivery.SELF_PICKUP) {
        return [...new Set(candidates.map((status) => status === OrderStatus.DELIVERING ? OrderStatus.DELIVERED : status))];
    }
    return candidates;
}

/**
 * Kiểm tra xem một bước chuyển trạng thái có hợp lệ hay không
 * 
 * @param currentStatus Trạng thái hiện tại
 * @param nextStatus Trạng thái muốn chuyển đến
 * @param permissions của người dùng (order:create, order:update:status , order:update:infor, order:update:delivery)
 * @returns boolean
 */
export function isValidTransition(
    currentStatus: OrderStatus,
    nextStatus: OrderStatus,
    orderDelivery: OrderDelivery,
    permissions: string[]
): boolean {
    const allowed = getAllowedTransitions(currentStatus, orderDelivery, permissions);
    return allowed.includes(nextStatus);
}


// ==============================================================================================================
// ==============================================================================================================

/**
 * Lấy nhãn hiển thị tiếng Việt tương ứng cho từng trạng thái đơn hàng
 */
export const STATUS_LABELS: Record<OrderStatus, string> = {
    [OrderStatus.CREATED]: "Đã tạo đơn",
    [OrderStatus.NO_STOCK]: "Chưa có hàng",
    [OrderStatus.PREPARING]: "Đang soạn",
    [OrderStatus.PREPARED]: "Đã soạn",
    [OrderStatus.DELIVERING]: "Đang giao",
    [OrderStatus.DELIVERED]: "Đã giao",
    [OrderStatus.CANCELLED]: "Huỷ đơn",
};

/**
 * Lấy mã màu CSS (hoặc class) tương ứng cho từng trạng thái đơn hàng để làm Badge UI
 */
export const STATUS_COLORS: Record<OrderStatus, string> = {
    [OrderStatus.CREATED]: "var(--color-status-created-bg, #29B6F6)",     // Xanh dương sáng rõ
    [OrderStatus.NO_STOCK]: "var(--color-status-no-stock-bg, #E57373)",    // Đỏ san hô dịu mắt
    [OrderStatus.PREPARING]: "var(--color-status-preparing-bg, #FFA726)",  // Cam ấm nổi bật
    [OrderStatus.PREPARED]: "var(--color-status-prepared-bg, #BA68C8)",    // Tím phong lan hiện đại
    [OrderStatus.DELIVERING]: "var(--color-status-delivering-bg, #26C6DA)",// Xanh ngọc đậm đà
    [OrderStatus.DELIVERED]: "var(--color-status-delivered-bg, #81C784)",  // Xanh lá dịu mát
    [OrderStatus.CANCELLED]: "var(--color-status-cancelled-bg, #90A4AE)",  // Xám đá trung tính
};

export const STATUS_TEXT_COLORS: Record<OrderStatus, string> = {
    [OrderStatus.CREATED]: "var(--color-text-created-text, #005F87)",     // Xanh dương đậm
    [OrderStatus.NO_STOCK]: "var(--color-text-no-stock-text, #B71C1C)",    // Đỏ đậm
    [OrderStatus.PREPARING]: "var(--color-text-preparing-text, #E65100)",  // Cam đậm
    [OrderStatus.PREPARED]: "var(--color-text-prepared-text, #4A148C)",    // Tím đậm
    [OrderStatus.DELIVERING]: "var(--color-text-delivering-text, #006064)",// Xanh ngọc đậm
    [OrderStatus.DELIVERED]: "var(--color-text-delivered-text, #1B5E20)",  // Xanh lá đậm
    [OrderStatus.CANCELLED]: "var(--color-text-cancelled-text, #37474F)",  // Xám đậm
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
}

export const PHOTO_TYPE_LABELS: Record<PhotoType, string> = {
    [PhotoType.BEFORE_DELIVERY]: "Ảnh trước khi giao hàng",
    [PhotoType.AFTER_DELIVERY]: "Ảnh sau khi giao hàng",
    [PhotoType.RECEIPT]: "Ảnh chụp biên nhận",
    [PhotoType.CONFIRM_RECEIPT_PAYMENT]: "Ảnh xác nhận thanh toán",
}

// type notification khi update order
export const TYPENOTIFICATION_LABELS: Record<TypeNotification, string> = {
    [TypeNotification.CREATE_ORDER]: "Tạo đơn hàng",
    [TypeNotification.UPDATE_ORDER_BASIC_INFO]: "Cập nhật thông tin cơ bản",
    [TypeNotification.UPDATE_ORDER_STATUS]: "Cập nhật trạng thái đơn hàng",
    [TypeNotification.UPDATE_DELIVERY_PERSON]: "Cập nhật người giao hàng",
    [TypeNotification.UPDATE_DELIVERY_INFO]: "Cập nhật thông tin giao hàng",
    [TypeNotification.UPDATE_PAYMENT_STATUS]: "Cập nhật trạng thái thanh toán",
    [TypeNotification.DELETE_ORDER]: "Xóa đơn",
    [TypeNotification.PAYMENT_ACTIVITY]: "Hoạt động thanh toán",
}


type TaskStatusType = NonNullable<OrderFilterParams['taskStatus']>;
export const TASK_STATUS_LABELS: Record<TaskStatusType, string> = {
    action_needed: "Cần thao tác",
    completed: "Đã hoàn thành",
    unpaid: "Chưa thanh toán",
    paid: "Đã thanh toán",
}

type OwnByMeType = NonNullable<OrderFilterParams["ownByMe"]>;
export const OWN_BY_ME_LABELS: Record<OwnByMeType, string> = {
    own: "Đơn của tôi",
    notassigned: "Không phải của tôi",
}

type SlaStatusType = NonNullable<OrderFilterParams['sla']>;
export const SLA_STATUS_LABELS: Record<SlaStatusType, string> = {
    late: "⚠ Trễ hạn",
    on_time: "✓ Đúng hạn",
}

/**
 * Lấy chỉ báo SLA (Service Level Agreement) dựa trên thời hạn bàn giao và trạng thái hiện tại của đơn hàng.
 * 
 * @param deadline - Thời hạn bàn giao (Date) của đơn hàng
 * @param status - Trạng thái hiện tại của đơn hàng (OrderStatus)
 * @returns Object chứa thông tin hiển thị SLA bao gồm: văn bản (text), mã màu (color), icon, fontWeight tương ứng
 */
export function getSlaIndicator(deadline: Date, status: OrderStatus) {
    const isCompleted = ["DELIVERED", "SELF_PICKUP", "CANCELLED"].includes(status);

    if (isCompleted) {
        return {
            text: "✅ Đã hoàn thành",
            color: "var(--color-success)",
            icon: CheckCircle,
            fontWeight: 400
        };
    }

    const now = new Date();
    const diff = deadline.getTime() - now.getTime();

    if (diff < 0) {
        return {
            text: "⚠ Đã trễ",
            color: "var(--color-danger)",
            icon: Ban,
            fontWeight: 900
        };
    }

    if (diff < 1 * 60 * 60 * 1000) {
        return {
            text: "⏳ Sắp trễ (Dưới 1h)",
            color: "var(--color-warning)",
            icon: AlertTriangle,
            fontWeight: 700
        };
    }

    return {
        text: "⏳ Trong thời hạn",
        color: "#2563eb",
        icon: Clock,
        fontWeight: 500
    };
}

/**
 * Chỉ báo SLA dành riêng cho màn chi tiết đơn hàng (X8).
 * Đơn đã hủy giữ nguyên hạn gốc và dừng theo dõi hạn thay vì báo hoàn thành.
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
