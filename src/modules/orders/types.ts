import { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType, TypeNotification } from "@prisma/client";

export { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType, TypeNotification };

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

    // fromStatus?: OrderStatus;
    // toStatus?: OrderStatus;
    // fromPayment?: PaymentStatus;
    // toPayment?: PaymentStatus;
    // note?: string;

    // // id người giao hàng 
    // oldDeliveryPersonId?: number;
    // newDeliveryPersonId?: number;
    // // địa chỉ giao hàng 
    // oldDeliveryAddress?: string;
    // newDeliveryAddress?: string;
    // // thông tin xe 
    // oldVehicleInfo?: string;
    // newVehicleInfo?: string;
    // // ghi chú khi giao hàng 
    // oldDispatchNote?: string;
    // newDispatchNote?: string;
}
// // type notification khi update order
// export enum TypeNotification {
//     CREATE_ORDER = "create_order",                        // tạo đơn
//     UPDATE_ORDER_BASIC_INFO = "update_order_basic_info",  // cập nhật thông tin cơ bản 
//     UPDATE_ORDER_STATUS = "update_order_status",          // cập nhật trạng thái đơn hàng
//     UPDATE_DELIVERY_PERSON = "update_delivery_person",    // cập nhật người giao hàng
//     UPDATE_DELIVERY_INFO = "update_delivery_info",        // cập nhật thông tin giao hàng
//     UPDATE_PAYMENT_STATUS = "update_payment_status",      // cập nhật trạng thái thanh toán
//     DELETE_ORDER = "delete_order"                         // xóa đơn
// }

export interface NotificationItem {
    notificationId: number;
    userId: number;
    logId: number;
    isRead: boolean;
    createdAt: Date;
    creatorName: string | null | undefined;

    orderId: number | null;
    orderCode: string | null;
    typeNotification?: TypeNotification;

    toStatus: OrderStatus | null;
    toPayment: PaymentStatus | null;
    oldDeliveryPersonName: string | undefined;
    newDeliveryPersonName: string | undefined;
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
