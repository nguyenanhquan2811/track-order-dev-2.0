"use server";

import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { prisma } from "@/infrastructure/db";
import { OrderStatus, PhotoType } from "@prisma/client";
import { nanoid } from "nanoid";
import { writeFile, mkdir, unlink } from "fs/promises";
import path from "path";
import { isValidTransition } from "@/modules/orders/transitions";
import { uploadPhotoSchema, updateDeliveryStatusSchema } from "./schema";
import { revalidatePath } from "next/cache";

// avaiable upload dir
const UPLOAD_DIR = process.env.UPLOAD_DIR || "./uploads";

/**
 * Upload ảnh minh chứng cho đơn hàng
 * - Validate quyền order:update
 * - Validate row-level security (chỉ upload cho đơn được assign)
 * - Validate business rule: BEFORE_DELIVERY trước DELIVERING, AFTER_DELIVERY + RECEIPT trước DELIVERED
 * - Lưu file vào disk, tạo record DeliveryPhoto
 */
export async function uploadDeliveryPhotoAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.ORDER.UPDATE_DELIVERY);

    const userId = session!.user.id;
    const orderId = Number(formData.get("orderId"));
    const photoType = formData.get("photoType") as PhotoType;
    const file = formData.get("file") as File;

    // Validate input
    const parsed = uploadPhotoSchema.safeParse({ orderId, photoType });
    if (!parsed.success) {
        throw new Error("Dữ liệu không hợp lệ");
    }

    // Validate file
    if (!file || file.size === 0) {
        throw new Error("Vui lòng chọn file ảnh");
    }
    if (file.size > 5 * 1024 * 1024) {
        throw new Error("Kích thước ảnh tối đa 5MB");
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("Chỉ chấp nhận ảnh JPEG, PNG, WebP");
    }

    // Row-level security: chỉ upload ảnh cho đơn được assign cho mình
    const order = await prisma.order.findFirst({
        where: { id: orderId, deliveryPersonId: userId },
    });
    if (!order) {
        throw new Error("Không tìm thấy đơn hàng hoặc bạn không được gán cho đơn này");
    }

    // Business rule validation
    if (photoType === PhotoType.BEFORE_DELIVERY && order.orderStatus !== OrderStatus.PREPARED) {
        throw new Error("Ảnh này chỉ được upload khi đơn ở trạng thái Đã soạn");
    }
    if (
        (photoType === PhotoType.AFTER_DELIVERY || photoType === PhotoType.RECEIPT) &&
        order.orderStatus !== OrderStatus.DELIVERING
    ) {
        throw new Error("Ảnh này chỉ được upload khi đơn đang giao");
    }

    // Save file
    const ext = file.name.split(".").pop() || "jpg";
    const filename = `${photoType.toLowerCase()}_${nanoid(10)}.${ext}`;
    const relativePath = `orders/${orderId}/${filename}`;
    const absolutePath = path.join(UPLOAD_DIR, relativePath);

    await mkdir(path.dirname(absolutePath), { recursive: true });
    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(absolutePath, buffer);

    // Create or replace photo record (unique constraint on [orderId, photoType])
    const photo = await prisma.deliveryPhoto.upsert({
        where: { orderId_photoType: { orderId, photoType } },
        update: {
            filePath: relativePath,
            fileSize: file.size,
            mimeType: file.type,
            uploadedById: userId,
        },
        create: {
            orderId,
            photoType,
            filePath: relativePath,
            fileSize: file.size,
            mimeType: file.type,
            uploadedById: userId,
        },
    });

    revalidatePath(`/deliveries/${orderId}`);
    revalidatePath("/deliveries");

    return { success: true, photo };
}

/**
 * Cập nhật trạng thái đơn hàng khi 
 * - Validate transition hợp lệ
 * - Ghi log OrderStatusLog + AuditLog trong transaction
//  */
// export async function updateDeliveryStatusAction(input: {
//     orderId: number;
//     nextStatus: OrderStatus;
//     note?: string;
// }) {
//     // check auth vs permission
//     const session = await auth();
//     requirePermission(session, PERMISSIONS.ORDER.UPDATE_STATUS);
//     const userId = session!.user.id;
//     const roleSlug = session!.user.roleSlug;

//     // check safe data input
//     const parsed = updateDeliveryStatusSchema.safeParse(input);
//     if (!parsed.success) {
//         throw new Error("Dữ liệu không hợp lệ");
//     }

//     // destructure data
//     const { orderId, nextStatus, note } = parsed.data;

//     // Row-level security
//     const order = await prisma.order.findFirst({
//         where: { id: orderId, deliveryPersonId: userId },
//     });
//     if (!order) {
//         throw new Error("Không tìm thấy đơn hàng hoặc bạn không được gán cho đơn này");
//     }

//     // Validate transition
//     if (!isValidTransition(order.orderStatus, nextStatus, roleSlug)) {
//         throw new Error(`Không thể chuyển từ ${order.orderStatus} sang ${nextStatus}`);
//     }

//     // update order + create log
//     await prisma.$transaction(async (tx) => {
//         await tx.order.update({
//             where: { id: orderId },
//             data: { orderStatus: nextStatus },
//         });

//         await tx.orderStatusLog.create({
//             data: {
//                 orderId,
//                 fromStatus: order.orderStatus,
//                 toStatus: nextStatus,
//                 note,
//                 changedById: userId,
//             },
//         });
//     });

//     revalidatePath(`/orders/${orderId}`);
//     revalidatePath("/orders");

//     return { success: true };
// }




// delete image uploaded    
export async function deleteDeliveryPhotoAction(photoId: number) {
    // double check auth and permission
    const session = await auth();
    requirePermission(session, PERMISSIONS.ORDER.UPDATE_DELIVERY);

    const userId = session!.user.id;

    // find photo
    const photo = await prisma.deliveryPhoto.findFirst({
        where: { id: photoId },
    });

    // check photo exists
    if (!photo) {
        throw new Error("Không tìm thấy ảnh");
    }

    // check permission, free for admin
    if (!(photo.uploadedById === userId) && !hasPermission(session?.user.permissions, PERMISSIONS.ORDER.DELETE)) {
        throw new Error("Bạn không có quyền xóa ảnh này");
    }

    // delete photo record
    await prisma.deliveryPhoto.delete({
        where: { id: photoId },
    });

    // delete file vật lý
    try {
        const absolutePath = path.join(UPLOAD_DIR, photo.filePath);
        await unlink(absolutePath);
    } catch (error) {
        console.error("Lỗi khi xóa file vật lý:", error);
    }

    revalidatePath(`/deliveries/${photo.orderId}`);
    revalidatePath("/deliveries");
    revalidatePath(`/orders/${photo.orderId}`);
    return { success: true };
}