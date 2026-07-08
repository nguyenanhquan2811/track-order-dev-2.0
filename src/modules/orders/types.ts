import { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType } from "@prisma/client";

export { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType };

/**
 * Interface cho tham số lọc danh sách đơn hàng (Filters)
 */
export interface OrderFilterParams {
    search?: string;        // Lọc theo mã đơn hàng hoặc tên khách hàng
    status?: OrderStatus;   // Lọc theo trạng thái đơn hàng
    paymentStatus?: PaymentStatus; // Lọc theo trạng thái thanh toán
    orderType?: OrderType;   // Lọc theo loại đơn hàng (Bình thường / Gấp)
    startDate?: string;     // Ngày tạo từ (YYYY-MM-DD)
    endDate?: string;       // Ngày tạo đến (YYYY-MM-DD)
    taskStatus?: "all" | "action_needed" | "completed"; // Lọc theo trạng thái công việc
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
    note?: string;
    // Thông tin giao nhận hàng (do điều phối cập nhật)
    deliveryAddress?: string;
    vehicleInfo?: string;
    deliveryPersonId?: number;
    dispatchNote?: string;
}

/** Định nghĩa interface cho Shipper */
export interface Shipper {
    id: number;
    name: string;
    phone_number: string;
}
