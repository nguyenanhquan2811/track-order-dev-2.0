"use server";

import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { prisma } from "@/infrastructure/db";

import { OrderDelivery, OrderStatus, PhotoType } from "@prisma/client";

// import { isValidTransition } from "@/modules/orders/transitions";
import { uploadPhotoSchema } from "./schema";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { nanoid } from "nanoid";
import { getAllowedTransitions, PHOTO_TYPE_LABELS, STATUS_LABELS } from "../orders/transitions";
import { hasPermission } from "@/permissions/guards";
import { success } from "zod";

// avaiable upload dir
// const UPLOAD_DIR = process.env.UPLOAD_DIR || "./uploads"; 

/**
 * Upload ảnh minh chứng cho đơn hàng
 * - Validate quyền order:update
 * - Validate row-level security (chỉ upload cho đơn được assign)
 * - Validate business rule: BEFORE_DELIVERY trước DELIVERING, AFTER_DELIVERY + RECEIPT trước DELIVERED
 * - Lưu file vào disk, tạo record DeliveryPhoto
 * 
 * @param formData - Dữ liệu từ form
 * @returns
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
    const parsed = uploadPhotoSchema.safeParse({ changeById: Number(userId), orderId: Number(orderId), photoType });
    if (!parsed.success) {
        throw new Error("Dữ liệu không hợp lệ");
    }

    // Validate file
    if (!files || files.length === 0) {
        throw new Error("Vui lòng chọn ít nhất 1 ảnh");
    }


    // gioi han kich thuoc mỗi ảnh
    if (files.some((file) => file.size > 3 * 1024 * 1024)) {
        throw new Error("Kích thước mỗi ảnh không được vượt quá 3MB sau khi nén tự động");
    }

    // check type and extension
    if (files.some((file) => {
        if (!file.type) {
            // Cho phép Android camera (type rỗng), nhưng PHẢI check bằng đuôi file (extension)
            const ext = file.name.split(".").pop()?.toLowerCase();
            return !["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext || "");
        }

        return !["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(file.type);
    })) {
        throw new Error("Chỉ chấp nhận định dạng ảnh JPEG, PNG, WebP, HEIC");
    }

    // upload payment proof photo
    if (photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) {
        // Row-level security: chỉ upload ảnh cho đơn được assign cho mình
        const order = await prisma.order.findFirst({
            where: { id: orderId, createdById: userId },
        });
        if (!order) {
            return {
                success: false,
                error: "Không tìm thấy đơn hàng hoặc bạn không được gán cho đơn này!",
            };

        }
        // check if payment status == PAID throw error
        const paymentProof = await prisma.order.findFirst({
            where: { id: orderId, paymentStatus: "PAID" },
        });
        if (paymentProof) {
            return {
                success: false,
                error: "Đơn hàng đã được thanh toán!",
            };

        }

    } else {
        // Row-level security: chỉ upload ảnh cho đơn được assign cho mình
        const order = await prisma.order.findFirst({
            where: { id: orderId, deliveryPersonId: userId },
        });
        if (!order) {
            return {
                success: false,
                error: "Không tìm thấy đơn hàng hoặc bạn không được gán cho đơn này!",
            };
            // throw new Error("Không tìm thấy đơn hàng hoặc bạn không được gán cho đơn này!");

        }
        const permissions = session!.user.permissions;
        const allowedTransitions = getAllowedTransitions(order.orderStatus, order.orderDelivery, permissions);

        // check before delivery allowd orderstatus.delivered
        if (photoType === PhotoType.BEFORE_DELIVERY && order.orderDelivery === OrderDelivery.DELIVERY) {
            if (allowedTransitions.includes(OrderStatus.DELIVERED)) {
                return {
                    success: false,
                    error: "Ảnh này chỉ được upload khi đơn ở trạng thái " + STATUS_LABELS[OrderStatus.PREPARED] + "!",
                };

            }
        }


        //  chụp ảnh khi khách đến lấy hàng hoặc giao thành công.
        if (
            (photoType === PhotoType.AFTER_DELIVERY ||
                photoType === PhotoType.RECEIPT) &&
            !allowedTransitions.includes(OrderStatus.DELIVERED)
        ) {
            return {
                success: false,
                error: "Ảnh này chỉ được upload khi giao hàng cho khách!",
            };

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
            const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
            const filename = `${photoType.toLowerCase()}_${nanoid(10)}_${i}.${ext}`;
            const relativePath = `orders/${orderId}/${filename}`;

            const buffer = Buffer.from(await file.arrayBuffer());

            // FIX ANDROID: file.type có thể rỗng khi chụp ảnh từ camera Android
            // Fallback: detect MIME type từ extension tên file
            const MIME_MAP: Record<string, string> = {
                jpg: "image/jpeg",
                jpeg: "image/jpeg",
                png: "image/png",
                webp: "image/webp",
                heic: "image/heic",
                heif: "image/heif",
            };
            const contentType = file.type || MIME_MAP[ext] || "image/jpeg";

            const { error: uploadError } = await supabaseAdmin.storage
                .from(bucketName)
                .upload(relativePath, buffer, {
                    contentType,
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

        // get order status
        const orderStatus = await prisma.order.findUnique({
            where: { id: orderId },
            select: { orderStatus: true },
        });

        // ghi order log
        await prisma.orderStatusLog.create({
            data: {
                orderId,
                changedById: Number(userId),
                toStatus: orderStatus!.orderStatus,
                note: `Upload ${PHOTO_TYPE_LABELS[photoType]} photo`,
            },
        });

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


/**
 * delete image uploaded   
 *
 * @param photoId - ID của ảnh cần xóa
 * @returns
 * @throws Error
 */
export async function deleteDeliveryPhotoAction(photoId: number) {
    // check row level security
    const session = await auth();


    try {
        // 1. Tìm bản ghi để lấy thông tin đường dẫn ảnh
        const photo = await prisma.deliveryPhoto.findUnique({
            where: { id: photoId },
            include: { order: true }
        });

        if (!photo) throw new Error("Không tìm thấy dữ liệu ảnh.");

        // rls check user upload photo
        if (session?.user.id !== photo.uploadedById) {
            // check permission if not owner
            requirePermission(session!, PERMISSIONS.ORDER.DELETE);
        }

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
        await prisma.orderStatusLog.create({
            data: {
                orderId: photo.orderId,
                changedById: session!.user.id,
                toStatus: photo.order.orderStatus,
                note: `Xóa ${PHOTO_TYPE_LABELS[photo.photoType]}`,
            },
        });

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

