import { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType, TypeNotification } from "@prisma/client";
import type { OrderListItem, OrderListProductionSummary } from "./application/queries/getOrderList";

export { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType, TypeNotification };
export type { OrderListItem, OrderListProductionSummary };

export type SerializedOrderListProductionSummary = Omit<OrderListProductionSummary, "closedAt"> & {
    closedAt: string | null;
};

/** Dates cross the HTTP pagination boundary as ISO strings. */
export type SerializedOrderListItem = Omit<OrderListItem, "createdAt" | "slaDeadline" | "latestProductionCase"> & {
    createdAt: string;
    slaDeadline: string;
    latestProductionCase: SerializedOrderListProductionSummary | null;
};

/** Lỗi dạng dữ liệu an toàn để trả qua ranh giới Server Action. */
export interface OrderActionFailure {
    code: string;
    message: string;
}

/** Contract thống nhất cho mọi Server Action của module đơn hàng. */
export type OrderActionResult<T> =
    | { success: true; message: string; data: T }
    | { success: false; error: OrderActionFailure };

/**
 * Interface cho tham số lọc danh sách đơn hàng (Filters)
 */
export interface OrderFilterParams {
    search?: string;        // Lọc theo mã đơn hàng hoặc tên khách hàng
    ownByMe?: "own" | "notassigned";      // Lọc theo đơn hàng do mình tạo/ giao
    taskStatus?: "action_needed" | "completed" | "unpaid" | "paid"; // Lọc theo trạng thái công việc
    status?: OrderStatus;   // Lọc theo trạng thái đơn hàng
    paymentStatus?: PaymentStatus; // Lọc theo trạng thái thanh toán
    orderType?: OrderType;   // Lọc theo loại đơn hàng (Bình thường / Gấp)
    orderDelivery?: OrderDelivery; // Lọc theo hình thức giao hàng (Giao hàng / Tự lấy)
    orderKind?: "all" | "standard" | "complaint"; // Lọc đơn gốc / đơn bù đổi (KN)
    supplierId?: string;    // ID NCC hoặc "none" (đơn SX chưa gán NCC)
    deliveryPersonId?: string; // ID người giao hoặc "unassigned"
    createdById?: string;   // ID người tạo đơn
    cutOrder?: string;      // Tìm theo nội dung lệnh cắt / YC hạn lệnh cắt
    note?: string;          // Tìm trong ghi chú bán hàng / điều phối / thu mua
    startDate?: string;     // Ngày tạo từ (YYYY-MM-DD)
    endDate?: string;       // Ngày tạo đến (YYYY-MM-DD)
    limit?: number;         // Số đơn tối đa mỗi lần tải (phân trang)
    skip?: number;          // Số đơn bỏ qua (offset cho phân trang)
    sla?: "late" | "on_time";          // Lọc theo SLA (trễ hoặc không trễ)
}


/**
 * Kiểu dữ liệu đầu vào khi tạo đơn hàng mới (DTO)
 */
export interface CreateOrderInput {
    orderCode: string;
    customerName: string;
    orderType: OrderType;
    orderDelivery: OrderDelivery;
    salesNote?: string;
    paymentStatus: PaymentStatus;
}

/**
 * Kiểu dữ liệu đầu vào khi cập nhật trạng thái đơn hàng
 */
export interface UpdateOrderStatusInput {
    orderId: number;
    toStatus: OrderStatus;
    toPayment?: PaymentStatus;
    note?: string | null;
    // Thông tin giao nhận hàng (do điều phối cập nhật)
    deliveryAddress?: string | null;
    vehicleInfo?: string | null;
    deliveryPersonId?: number | null;
    dispatchNote?: string | null;
}

/** Định nghĩa interface cho Shipper */
export interface Shipper {
    id: number;
    name: string;
    phone_number: string;
}

/**
 * Interface UpdateOrderEvent 
 */
export interface UpdateOrderEvent {
    orderId: number;
    orderCode: string;
    /** Monotonic revision dùng để bỏ qua realtime event cũ/đến sai thứ tự. */
    version: number;
    // inf người tạo ra thay đổi
    creator: {
        id: number;
        name: string;
    };
    createById: number;

    // type
    typeNotification: TypeNotification;

    // id của OrderStatusLog
    logId: number | undefined;
}

export interface NotificationItem {
    notificationId: number;
    userId: number;
    eventId?: number;
    eventCode?: string;
    logId: number;
    isRead: boolean;
    createdAt: Date;
    creatorName: string | null | undefined;

    orderId: number | null;
    orderCode: string | null;
    typeNotification?: TypeNotification;
    /** URL đích đã được server chọn theo audience scope của event. */
    targetUrl: string;

    toStatus: OrderStatus | null;
    toPayment: PaymentStatus | null;
    oldDeliveryPersonName: string | undefined;
    newDeliveryPersonName: string | undefined;
    presentation: {
        title: string;
        label: string;
        description: string;
    };
}

// --------------------------   

// định nghĩa interface cho update order basic infor
export interface FormDataForEdit {
    orderId: number;
    orderCode: string;
    customerName: string;
    orderType: OrderType,
    orderDelivery: OrderDelivery | undefined,
    salesNote: string | undefined
};
