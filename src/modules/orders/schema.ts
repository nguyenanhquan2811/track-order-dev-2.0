import { z } from "zod";
import { OrderType, OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import { vndAmountStringSchema } from "@/modules/payments/domain/amount";

/**
 * Zod Schema để validate dữ liệu khi tạo đơn hàng mới
 */
export const createOrderSchema = z.object({
    orderCode: z
        .string()
        .min(5, "Mã đơn hàng phải từ 5 ký tự trở lên")
        .max(7, "Mã đơn hàng tối đa 7 ký tự")
        .trim()
        .regex(/^BH[0-9]{3,5}$/, "Mã đơn hàng phải có định dạng BH và 3–5 chữ số"),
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
}).superRefine((value, context) => {
    if (value.paymentStatus !== PaymentStatus.CASH && !value.totalAmount) {
        context.addIssue({
            code: "custom",
            path: ["totalAmount"],
            message: "Số tiền cần thanh toán là bắt buộc với đơn không dùng tiền mặt",
        });
    }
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
