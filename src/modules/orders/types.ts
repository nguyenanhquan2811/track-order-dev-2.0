import { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType } from "@prisma/client";

export { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType };

/**
 * Interface cho tham số lọc danh sách đơn hàng (Filters)
 */
export interface OrderFilterParams {
    search?: string | undefined;        // Lọc theo mã đơn hàng hoặc tên khách hàng
    ownByMe?: "own" | "notassigned" | undefined;      // Lọc theo đơn hàng do mình tạo/ giao
    taskStatus?: "action_needed" | "completed" | "unpaid" | "paid" | undefined; // Lọc theo trạng thái công việc
    status?: OrderStatus | undefined;   // Lọc theo trạng thái đơn hàng
    paymentStatus?: PaymentStatus | undefined; // Lọc theo trạng thái thanh toán
    orderType?: OrderType | undefined;   // Lọc theo loại đơn hàng (Bình thường / Gấp)
    orderDelivery?: OrderDelivery | undefined; // Lọc theo hình thức giao hàng (Giao hàng / Tự lấy)
    startDate?: string | undefined;     // Ngày tạo từ (YYYY-MM-DD)
    endDate?: string | undefined;       // Ngày tạo đến (YYYY-MM-DD)
    limit?: number | undefined;         // Số đơn tối đa mỗi lần tải (phân trang)
    skip?: number | undefined;          // Số đơn bỏ qua (offset cho phân trang)
    sla?: "late" | "on_time" | undefined;          // Lọc theo SLA (trễ hoặc không trễ)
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
