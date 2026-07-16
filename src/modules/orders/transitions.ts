import { OrderStatus, OrderType, OrderDelivery, PaymentStatus, Prisma, PhotoType } from "@prisma/client";
import { Clock, Ban, CheckCircle, AlertTriangle } from "lucide-react";
import { PERMISSIONS } from "@/permissions/registry";
import { permission } from "process";

/**
 * Định nghĩa danh sách các trạng thái kế tiếp hợp lệ từ một trạng thái hiện tại,
 * tương ứng với từng vai trò (Role Slug).
 * nên render từ database, 
//  */
// const TRANSITION_RULES: Record<OrderStatus, Record<string, OrderStatus[]>> = {
//     // 
//     [OrderStatus.CREATED]: {
//         admin: [OrderStatus.PREPARING, OrderStatus.NO_STOCK, OrderStatus.CANCELLED],
//         sales: [OrderStatus.CANCELLED],
//         coordinator: [OrderStatus.PREPARING, OrderStatus.NO_STOCK],
//         delivery: [],
//         accountant: [],
//     },
//     // 
//     [OrderStatus.NO_STOCK]: {
//         admin: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
//         sales: [OrderStatus.CANCELLED],
//         coordinator: [OrderStatus.PREPARING],
//         delivery: [],
//         accountant: [],
//     },
//     // 
//     [OrderStatus.PREPARING]: {
//         admin: [OrderStatus.PREPARED, OrderStatus.NO_STOCK, OrderStatus.CANCELLED],
//         sales: [OrderStatus.CANCELLED],
//         coordinator: [OrderStatus.PREPARED, OrderStatus.NO_STOCK],
//         delivery: [],
//         accountant: [],
//     },
//     // 
//     [OrderStatus.PREPARED]: {
//         admin: [OrderStatus.DELIVERING, OrderStatus.CANCELLED],
//         sales: [OrderStatus.CANCELLED],
//         coordinator: [],
//         delivery: [OrderStatus.DELIVERING],
//         accountant: [],
//     },
//     [OrderStatus.DELIVERING]: {
//         admin: [OrderStatus.DELIVERED, OrderStatus.CANCELLED],
//         sales: [OrderStatus.CANCELLED],
//         coordinator: [],
//         delivery: [OrderStatus.DELIVERED],
//         accountant: [],
//     },
//     [OrderStatus.DELIVERED]: {
//         admin: [],
//         sales: [],
//         coordinator: [],
//         delivery: [],
//         accountant: [],
//     },
//     [OrderStatus.CANCELLED]: {
//         admin: [OrderStatus.CREATED],
//         sales: [OrderStatus.CREATED],
//         coordinator: [],
//         delivery: [],
//         accountant: [],
//     },
// };

/**
 * Lấy danh sách các trạng thái tiếp theo hợp lệ dựa trên trạng thái hiện tại và vai trò người dùng
 * 
 * @param currentStatus Trạng thái hiện tại của đơn hàng
 * @param roleSlug Slug của vai trò người dùng (admin, sales, coordinator, delivery, accountant)
 * @returns Mảng các trạng thái hợp lệ tiếp theo
 */
// export function getAllowedTransitions(currentStatus: OrderStatus, roleSlug: string): OrderStatus[] {
//     const roleRules = TRANSITION_RULES[currentStatus];
//     if (!roleRules) return [];
//     return roleRules[roleSlug] || []; // trả về mảng 1 chiều(phần tử của mảng 2 chiều ) các trạng thái hợp lệ tiếp theo, cấu trúc là mảng dựa theo Role và CurrentStatus
// }

/**
 * Kiểm tra xem một bước chuyển trạng thái có hợp lệ hay không
 * 
 * @param currentStatus Trạng thái hiện tại
 * @param nextStatus Trạng thái muốn chuyển đến
 * @param roleSlug Vai trò của người thực hiện
 * @returns boolean
 */
// export function isValidTransition(
//     currentStatus: OrderStatus,
//     nextStatus: OrderStatus,
//     roleSlug: string
// ): boolean {
//     const allowed = getAllowedTransitions(currentStatus, roleSlug);
//     return allowed.includes(nextStatus);
// }

// ==============================================================================================================
// ==============================================================================================================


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
            requiredPermissions: [PERMISSIONS.ORDER.DELETE],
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
            requiredPermissions: [PERMISSIONS.ORDER.DELETE],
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
            requiredPermissions: [PERMISSIONS.ORDER.DELETE],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.PREPARED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY],
            allowedStatuses: [OrderStatus.DELIVERING, OrderStatus.NO_STOCK],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.DELETE],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.DELIVERING]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY],
            allowedStatuses: [OrderStatus.DELIVERED, OrderStatus.PREPARED],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.DELETE],
            allowedStatuses: [OrderStatus.CANCELLED],
        },
    ],
    [OrderStatus.DELIVERED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.DELETE],
            allowedStatuses: [],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS],
            allowedStatuses: [],
        },
    ],
    [OrderStatus.CANCELLED]: [
        {
            requiredPermissions: [PERMISSIONS.ORDER.CREATE],
            allowedStatuses: [OrderStatus.CREATED],
        },
        {
            requiredPermissions: [PERMISSIONS.ORDER.UPDATE_STATUS],
            allowedStatuses: [],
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
    // Đơn khách đến lấy khi đã soạn xong -> chỉ được chuyển sang DELIVERED
    if (currentStatus === OrderStatus.PREPARED && orderDelivery === OrderDelivery.SELF_PICKUP) {
        return [OrderStatus.DELIVERED, OrderStatus.NO_STOCK, OrderStatus.CANCELLED];
    }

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

    // Deduplicate: loại bỏ trùng lặp nếu nhiều rule trả về cùng 1 status
    return [...new Set(allowedTransitions)];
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
    [OrderStatus.CREATED]: "var(--color-status-created, #0070f3)",
    [OrderStatus.NO_STOCK]: "var(--color-status-no-stock, #ff0000)",
    [OrderStatus.PREPARING]: "var(--color-status-preparing, #f5a623)",
    [OrderStatus.PREPARED]: "var(--color-status-prepared, #7928ca)",
    [OrderStatus.DELIVERING]: "var(--color-status-delivering, #0070f3)",
    [OrderStatus.DELIVERED]: "var(--color-status-delivered, #00ff00)",
    [OrderStatus.CANCELLED]: "var(--color-status-cancelled, #718096)",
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
};

export const PAYMENT_COLORS: Record<PaymentStatus, string> = {
    CASH: "#0044ffff",
    PAID: "#00ff26ff",
    PAY_LATER: "#ca8a04",
    NOT_CONFIRMED: "#64748b",
    DEBT: "#dc2626",
}

export const PHOTO_TYPE_LABELS: Record<PhotoType, string> = {
    [PhotoType.BEFORE_DELIVERY]: "Ảnh trước khi giao hàng",
    [PhotoType.AFTER_DELIVERY]: "Ảnh sau khi giao hàng",
    [PhotoType.RECEIPT]: "Ảnh chụp biên nhận",
    [PhotoType.CONFIRM_RECEIPT_PAYMENT]: "Ảnh xác nhận thanh toán",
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
            color: "#01aa3fff",
            icon: CheckCircle,
            fontWeight: 400
        };
    }

    const now = new Date();
    const diff = deadline.getTime() - now.getTime();

    if (diff < 0) {
        return {
            text: "⚠ Đã trễ",
            color: "#dc2626",
            icon: Ban,
            fontWeight: 1000
        };
    }

    if (diff < 1 * 60 * 60 * 1000) {
        return {
            text: "⏳ Sắp trễ (Dưới 1h)",
            color: "#ff5900ff",
            icon: AlertTriangle,
            fontWeight: 800
        };
    }

    return {
        text: "⏳ Trong thời hạn",
        color: "#2563eb",
        icon: Clock,
        fontWeight: 500
    };
}