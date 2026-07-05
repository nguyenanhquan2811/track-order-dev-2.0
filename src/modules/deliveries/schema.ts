import { z } from "zod";
import { OrderStatus, PhotoType } from "@prisma/client";

/**
 * Schema cho upload ảnh minh chứng
 */
export const uploadPhotoSchema = z.object({
    orderId: z.coerce.number().int().positive(),
    photoType: z.nativeEnum(PhotoType),
    // File validation sẽ được xử lý trong action (size, mime)
});

/**
 * Schema cho cập nhật trạng thái đơn (Delivery)
 */
export const updateDeliveryStatusSchema = z.object({
    orderId: z.coerce.number().int().positive(),
    nextStatus: z.nativeEnum(OrderStatus),
    note: z.string().max(500).optional(),
});
