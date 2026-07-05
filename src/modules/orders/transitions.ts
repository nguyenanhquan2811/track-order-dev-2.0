import { OrderStatus } from "@prisma/client";

/**
 * Định nghĩa danh sách các trạng thái kế tiếp hợp lệ từ một trạng thái hiện tại,
 * tương ứng với từng vai trò (Role Slug).
 * nên render từ database, 
 */
const TRANSITION_RULES: Record<OrderStatus, Record<string, OrderStatus[]>> = {
    // 
    [OrderStatus.CREATED]: {
        admin: [OrderStatus.PREPARING, OrderStatus.NO_STOCK, OrderStatus.CANCELLED, OrderStatus.SELF_PICKUP],
        sales: [OrderStatus.SELF_PICKUP, OrderStatus.CANCELLED],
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
        admin: [OrderStatus.PREPARED, OrderStatus.NO_STOCK, OrderStatus.CANCELLED, OrderStatus.SELF_PICKUP],
        sales: [OrderStatus.SELF_PICKUP, OrderStatus.CANCELLED],
        coordinator: [OrderStatus.PREPARED, OrderStatus.NO_STOCK],
        delivery: [],
        accountant: [],
    },
    // 
    [OrderStatus.PREPARED]: {
        admin: [OrderStatus.DELIVERING, OrderStatus.SELF_PICKUP, OrderStatus.CANCELLED],
        sales: [OrderStatus.SELF_PICKUP, OrderStatus.CANCELLED],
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
    [OrderStatus.SELF_PICKUP]: {
        admin: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
        sales: [OrderStatus.CANCELLED],
        coordinator: [OrderStatus.PREPARING],
        delivery: [],
        accountant: [],
    },
    [OrderStatus.CANCELLED]: {
        admin: [OrderStatus.CREATED],
        sales: [OrderStatus.CREATED],
        coordinator: [],
        delivery: [],
        accountant: [],
    }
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
    [OrderStatus.SELF_PICKUP]: "Khách tự nhận",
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
    [OrderStatus.SELF_PICKUP]: "var(--color-status-self-pickup, #4a5568)",
    [OrderStatus.CANCELLED]: "var(--color-status-cancelled, #718096)",
};
