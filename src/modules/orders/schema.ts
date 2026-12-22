import { z } from "zod";
import { OrderType, OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import { vndAmountStringSchema } from "@/modules/payments/domain/amount";

/**
 * Zod Schema dùng chung cho thông tin lệnh cắt (tạo đơn kèm lệnh cắt).
 * trim() chỉ dùng để chặn chuỗi toàn khoảng trắng; dữ liệu gốc được giữ nguyên.
 */
export const cutOrderFieldsSchema = z.object({
    cutOrderText: z
        .string()
        .max(10_000, "Nội dung lệnh cắt tối đa 10.000 ký tự")
        .refine((value) => value.trim().length > 0, "Vui lòng nhập nội dung lệnh cắt"),
    requestedSlaText: z
        .string()
        .max(2_000, "Yêu cầu hạn SLA tối đa 2.000 ký tự")
        .refine((value) => value.trim().length > 0, "Vui lòng nhập yêu cầu hạn SLA"),
    nextTrack: z.enum(["CUTTING", "PULLING"], {
        message: "Vui lòng chọn hướng xử lý tiếp theo (Đang cắt hoặc Đang kéo)",
    }),
}).strict();

/**
 * Zod Schema để validate dữ liệu khi tạo đơn hàng mới
 */
export const createOrderSchema = z.object({
    orderCode: z
        .string()
        .trim()
        .regex(/^BH[0-9]{5}$/, "Mã đơn hàng phải có định dạng BH và 5 chữ số")
        .length(7, "Mã đơn hàng phải có 7 ký tự"),
    customerName: z
        .string()
        .min(2, "Tên khách hàng phải từ 2 ký tự trở lên")
        .max(255, "Tên khách hàng tối đa 255 ký tự")
        .trim(),
    orderType: z.nativeEnum(OrderType, {
        message: "Loại đơn hàng không hợp lệ",
    }),
    orderDelivery: z.nativeEnum(OrderDelivery, {
        message: "Phương thức nhận hàng không hợp lệ",
    }),
    salesNote: z.string().max(1000, "Ghi chú tối đa 1000 ký tự").optional().nullable(),
    paymentStatus: z.nativeEnum(PaymentStatus, {
        message: "Trạng thái thanh toán không hợp lệ",
    }),
    totalAmount: vndAmountStringSchema.nullable().optional(),
    cutOrder: cutOrderFieldsSchema.optional(),
});

/**
 * Zod Schema để validate dữ liệu khi cập nhật thông tin cơ bản của đơn hàng
 * (customerName, orderType, orderDelivery, salesNote, paymentStatus)
 */
export const updateOrderBasicInfoSchema = z.object({
    orderId: z.number().int().positive("ID đơn hàng không hợp lệ"),
    customerName: z
        .string()
        .min(2, "Tên khách hàng phải từ 2 ký tự trở lên")
        .max(255, "Tên khách hàng tối đa 255 ký tự")
        .trim()
        .optional(),
    orderType: z.nativeEnum(OrderType, {
        message: "Loại đơn hàng không hợp lệ",
    }).optional(),
    orderDelivery: z.nativeEnum(OrderDelivery, {
        message: "Phương thức nhận hàng không hợp lệ",
    }).optional(),
    salesNote: z.string().max(1000, "Ghi chú tối đa 1000 ký tự").optional().nullable(),
    paymentStatus: z.nativeEnum(PaymentStatus, {
        message: "Trạng thái thanh toán không hợp lệ",
    }).optional(),
    totalAmount: vndAmountStringSchema.nullable().optional(),
});

/**
 * Zod Schema để validate dữ liệu khi cập nhật trạng thái đơn hàng
 */
export const updateOrderStatusSchema = z.object({
    orderId: z.number().int().positive("ID đơn hàng không hợp lệ"),
    toStatus: z.nativeEnum(OrderStatus, {
        message: "Trạng thái chuyển đổi không hợp lệ",
    }),
    toPayment: z.nativeEnum(PaymentStatus).optional(),
    note: z.string().max(1000, "Ghi chú đổi trạng thái tối đa 1000 ký tự").optional().nullable(),

    // Các trường phục vụ cho khâu điều phối
    deliveryAddress: z.string().max(500, "Địa chỉ tối đa 500 ký tự").optional().nullable(),
    vehicleInfo: z.string().max(255, "Thông tin xe tối đa 255 ký tự").optional().nullable(),
    deliveryPersonId: z.number().int().positive().optional().nullable(),
    dispatchNote: z.string().max(1000, "Ghi chú điều phối tối đa 1000 ký tự").optional().nullable(),
});
