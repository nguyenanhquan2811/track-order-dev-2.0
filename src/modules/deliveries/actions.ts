"use server";

import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { prisma } from "@/infrastructure/db";

import { OrderStatus, PhotoType } from "@prisma/client";

// import { isValidTransition } from "@/modules/orders/transitions";
import { uploadPhotoSchema, updateDeliveryStatusSchema } from "./schema";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { nanoid } from "nanoid";
import { file } from "zod";

// avaiable upload dir
// const UPLOAD_DIR = process.env.UPLOAD_DIR || "./uploads";

/**
 * Upload ảnh minh chứng cho đơn hàng
 * - Validate quyền order:update
 * - Validate row-level security (chỉ upload cho đơn được assign)
 * - Validate business rule: BEFORE_DELIVERY trước DELIVERING, AFTER_DELIVERY + RECEIPT trước DELIVERED
 * - Lưu file vào disk, tạo record DeliveryPhoto
 */
export async function uploadDeliveryPhotoAction(formData: FormData) {
    const session = await auth();
    const photoType = formData.get("photoType") as PhotoType;

    if (photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) {
        requirePermission(session, PERMISSIONS.PAYMENT.UPDATE);
    } else {
        requirePermission(session, PERMISSIONS.ORDER.UPDATE_DELIVERY);
    }
    const userId = session!.user.id;
    const orderId = Number(formData.get("orderId"));
    const files = formData.getAll("file") as File[]; // get multiple files (name="file" from form)

    // Validate input
    const parsed = uploadPhotoSchema.safeParse({ orderId, photoType });
    if (!parsed.success) {
        throw new Error("Dữ liệu không hợp lệ");
    }

    // Validate file
    if (!files || files.length === 0) {
        throw new Error("Vui lòng chọn ít nhất 1 ảnh");
    }

    // gioi han kich thuoc mỗi ảnh
    // if (files.some((file) => file.size > 3 * 1024 * 1024)) {
    //     throw new Error("Kích thước mỗi ảnh không được vượt quá 3MB sau khi nén tự động");
    // }

    //  check dinh dang anh
    if (files.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
        throw new Error("Chỉ chấp nhận định dạng ảnh JPEG, PNG, WebP");
    }

    // upload payment proof photo
    if (photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) {
        // check order exists
        const order = await prisma.order.findFirst({
            where: { id: orderId },
        });
        if (!order) {
            throw new Error("Không tìm thấy đơn hàng!");
        }

        // check if payment status == PAID throw error
        const paymentProof = await prisma.order.findFirst({
            where: { id: orderId, paymentStatus: "PAID" },
        });
        if (paymentProof) {
            throw new Error("Đơn hàng đã được thanh toán!");
        }

    } else {
        // Row-level security: chỉ upload ảnh cho đơn được assign cho mình
        const order = await prisma.order.findFirst({
            where: { id: orderId, deliveryPersonId: userId },
        });
        if (!order) {
            throw new Error("Không tìm thấy đơn hàng hoặc bạn không được gán cho đơn này!");
        }

        // Business rule validation
        if (photoType === PhotoType.BEFORE_DELIVERY && order.orderStatus !== OrderStatus.PREPARED) {
            throw new Error("Ảnh này chỉ được upload khi đơn ở trạng thái Đã soạn!");
        }
        if (
            (photoType === PhotoType.AFTER_DELIVERY || photoType === PhotoType.RECEIPT) &&
            order.orderStatus !== OrderStatus.DELIVERING
        ) {
            throw new Error("Ảnh này chỉ được upload khi đơn đang giao!");
        }
    }

    // Save file
    // const ext = file.name.split(".").pop() || "jpg";
    // const filename = `${photoType.toLowerCase()}_${nanoid(10)}.${ext}`;
    // const relativePath = `orders/${orderId}/${filename}`;
    // const absolutePath = path.join(UPLOAD_DIR, relativePath);

    // await mkdir(path.dirname(absolutePath), { recursive: true });
    // const buffer = Buffer.from(await file.arrayBuffer());
    // await writeFile(absolutePath, buffer);
    try {
        const bucketName = "photos";

        // Upload multiple files to Supabase and create multiple DeliveryPhoto records
        const createdPhotos = [];

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const ext = file.name.split(".").pop() || "jpg";
            const filename = `${photoType.toLowerCase()}_${nanoid(10)}_${i}.${ext}`;
            const relativePath = `orders/${orderId}/${filename}`;

            const buffer = Buffer.from(await file.arrayBuffer());

            const { error: uploadError } = await supabaseAdmin.storage
                .from(bucketName)
                .upload(relativePath, buffer, {
                    contentType: file.type,
                    upsert: true
                });

            if (uploadError) throw uploadError;

            const { data: { publicUrl } } = supabaseAdmin.storage
                .from(bucketName)
                .getPublicUrl(relativePath);

            const photo = await prisma.deliveryPhoto.create({
                data: {
                    orderId,
                    photoType,
                    filePath: publicUrl,
                    fileSize: file.size,
                    mimeType: file.type,
                    uploadedById: userId,
                },
            });

            createdPhotos.push(photo);
        }

        // 6. Làm mới lại giao diện các trang liên quan
        revalidatePath(`/orders/${orderId}`);
        revalidatePath("/orders");

        return { success: true, photos: createdPhotos };
    }
    catch (error: any) {
        console.error("Lỗi upload:", error);
        return { success: false, error: error.message || "Không thể upload ảnh" };
    }
}


// delete image uploaded    
// modules/deliveries/actions.ts

export async function deleteDeliveryPhotoAction(photoId: number) {
    try {
        // 1. Tìm bản ghi để lấy thông tin đường dẫn ảnh
        const photo = await prisma.deliveryPhoto.findUnique({
            where: { id: photoId },
        });

        if (!photo) throw new Error("Không tìm thấy dữ liệu ảnh.");

        // 2. Bóc tách lấy đường dẫn relativePath từ chuỗi Public URL của Supabase
        // Ví dụ: từ "https://supabase.co"
        // Cần lấy đoạn: "orders/123/proof.jpg"
        const bucketName = "photos";
        const urlParts = photo.filePath.split(`${bucketName}/`);
        const relativePathOnStorage = urlParts[1];

        if (relativePathOnStorage) {
            // Xóa file vật lý trên Supabase Storage
            const { error: deleteStorageError } = await supabaseAdmin.storage
                .from(bucketName)
                .remove([relativePathOnStorage]);

            if (deleteStorageError) {
                console.error("Lỗi xóa file trên Supabase Storage:", deleteStorageError);
            }
        }

        // 3. Xóa bản ghi trong Database bằng Prisma
        await prisma.deliveryPhoto.delete({
            where: { id: photoId },
        });

        // 4. Làm mới lại giao diện (sửa để khớp với route orders)
        revalidatePath(`/orders/${photo.orderId}`);
        revalidatePath("/orders");

        return { success: true };
    } catch (error: any) {
        console.error("Lỗi xử lý xóa ảnh:", error);
        return { success: false, error: error.message || "Không thể xóa ảnh" };
    }
}

