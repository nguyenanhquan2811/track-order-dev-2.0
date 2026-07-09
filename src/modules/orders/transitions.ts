import { OrderStatus, OrderType, OrderDelivery, PaymentStatus, Prisma } from "@prisma/client";
import { Clock, Ban, CheckCircle, AlertTriangle } from "lucide-react";
/**
 * Định nghĩa danh sách các trạng thái kế tiếp hợp lệ từ một trạng thái hiện tại,
 * tương ứng với từng vai trò (Role Slug).
 * nên render từ database, 
 */
const TRANSITION_RULES: Record<OrderStatus, Record<string, OrderStatus[]>> = {
    // 
    [OrderStatus.CREATED]: {
        admin: [OrderStatus.PREPARING, OrderStatus.NO_STOCK, OrderStatus.CANCELLED],
        sales: [OrderStatus.CANCELLED],
        coordinator: [OrderStatus.PREPARING, OrderStatus.NO_STOCK],
        delivery: [],
        accountant: [],
    },
    // 
    [OrderStatus.NO_STOCK]: {
        admin: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
        sales: [OrderStatus.CANCELLED],
        coordinator: [OrderStatus.PREPARING],
        delivery: [],
        accountant: [],
    },
    // 
    [OrderStatus.PREPARING]: {
        admin: [OrderStatus.PREPARED, OrderStatus.NO_STOCK, OrderStatus.CANCELLED],
        sales: [OrderStatus.CANCELLED],
        coordinator: [OrderStatus.PREPARED, OrderStatus.NO_STOCK],
        delivery: [],
        accountant: [],
    },
    // 
    [OrderStatus.PREPARED]: {
        admin: [OrderStatus.DELIVERING, OrderStatus.CANCELLED],
        sales: [OrderStatus.CANCELLED],
        coordinator: [],
        delivery: [OrderStatus.DELIVERING],
        accountant: [],
    },
    [OrderStatus.DELIVERING]: {
        admin: [OrderStatus.DELIVERED, OrderStatus.CANCELLED],
        sales: [OrderStatus.CANCELLED],
        coordinator: [],
        delivery: [OrderStatus.DELIVERED],
        accountant: [],
    },
    [OrderStatus.DELIVERED]: {
        admin: [],
        sales: [],
        coordinator: [],
        delivery: [],
        accountant: [],
    },
    [OrderStatus.CANCELLED]: {
        admin: [OrderStatus.CREATED],
        sales: [OrderStatus.CREATED],
        coordinator: [],
        delivery: [],
        accountant: [],
    },
};

/**
 * Lấy danh sách các trạng thái tiếp theo hợp lệ dựa trên trạng thái hiện tại và vai trò người dùng
 * 
 * @param currentStatus Trạng thái hiện tại của đơn hàng
 * @param roleSlug Slug của vai trò người dùng (admin, sales, coordinator, delivery, accountant)
 * @returns Mảng các trạng thái hợp lệ tiếp theo
 */
export function getAllowedTransitions(currentStatus: OrderStatus, roleSlug: string): OrderStatus[] {
    const roleRules = TRANSITION_RULES[currentStatus];
    if (!roleRules) return [];
    return roleRules[roleSlug] || [];
}

/**
 * Kiểm tra xem một bước chuyển trạng thái có hợp lệ hay không
 * 
 * @param currentStatus Trạng thái hiện tại
 * @param nextStatus Trạng thái muốn chuyển đến
 * @param roleSlug Vai trò của người thực hiện
 * @returns boolean
 */
export function isValidTransition(
    currentStatus: OrderStatus,
    nextStatus: OrderStatus,
    roleSlug: string
): boolean {
    const allowed = getAllowedTransitions(currentStatus, roleSlug);
    return allowed.includes(nextStatus);
}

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
    PAID: "Đã thanh toán",
    PAY_LATER: "Thanh toán sau",
    NOT_CONFIRMED: "Chưa thanh toán",
    DEBT: "Công nợ",
};

export const PAYMENT_COLORS: Record<PaymentStatus, string> = {
    PAID: "#16a34a",
    PAY_LATER: "#ca8a04",
    NOT_CONFIRMED: "#64748b",
    DEBT: "#dc2626",
}

/**
 * Lấy chỉ báo SLA (Service Level Agreement) dựa trên thời hạn bàn giao và trạng thái hiện tại của đơn hàng.
 * 
 * @param deadline - Thời hạn bàn giao (Date) của đơn hàng
 * @param status - Trạng thái hiện tại của đơn hàng (OrderStatus)
 * @returns Object chứa thông tin hiển thị SLA bao gồm: văn bản (text), mã màu (color) và icon tương ứng
 */
export function getSlaIndicator(deadline: Date, status: OrderStatus) {
    const isCompleted = ["DELIVERED", "SELF_PICKUP", "CANCELLED"].includes(status);

    if (isCompleted) {
        return {
            text: "✅ Đã hoàn thành",
            color: "#16a34a",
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
            color: "#ea580c",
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