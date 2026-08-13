"use server";

import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import { revalidatePath } from "next/cache";
import { hasPermission } from "@/permissions/guards";
import { OrderStatus, PaymentStatus, PhotoType, TypeNotification } from "@prisma/client";
import { formatDateTime } from "@/shared/utils/sla";
import { deleteDeliveryPhotoAction } from "../deliveries/actions";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { createOrderSchema, updateOrderStatusSchema } from "./schema";
import { FormDataForEdit } from "./types";

import {
    broadcastOrderUpdate,
    broadcastPersistedOrderUpdate,
} from "@/modules/realtime/actions";
import recordUpdateOrderEvent from "./services/recordUpdateOrder";
import {
    checkAllowedStatusTransition,
    checkAllowedPaymentTransition,
    checkAllowedDeliveryInfoTransition,
} from "./services/actions.services";


/**
 * Server Action để tạo mới một đơn hàng (chỉ dành cho Sales / Admin)
 */
export async function createOrderAction(formData: unknown) {
    const session = await auth();
    // 1. Double check permission
    requirePermission(session, PERMISSIONS.ORDER.CREATE);

    const inputData = formData instanceof FormData ? {
        orderCode: formData.get("orderCode")?.toString() || "",
        customerName: formData.get("customerName")?.toString() || "",
        orderType: formData.get("orderType")?.toString() || "",
        orderDelivery: formData.get("orderDelivery")?.toString() || "",
        paymentStatus: formData.get("paymentStatus")?.toString() || "",
        salesNote: formData.get("salesNote")?.toString() || undefined,
    } : formData;

    // 2. Validate dữ liệu đầu vào bằng Zod
    const validated = createOrderSchema.safeParse(inputData);
    if (!validated.success) {
        return {
            success: false,
            error: validated.error.issues[0].message,
        };
    }

    // lấy data sạch
    const data = validated.data;
    const userId = session!.user!.id;

    // 2.1 check order code sau BH không được chứa ký tự đặc biệt, chỉ được chứa số
    const orderCode = data.orderCode.trim().toUpperCase();
    const orderCodeWithoutBH = orderCode.replace(/^BH/, "");
    if (!/^[0-9]+$/.test(orderCodeWithoutBH)) {
        return {
            success: false,
            error: "Mã đơn hàng (Số chứng từ) sau BH chỉ được chứa số.",
        };
    }

    try {
        // Kiểm tra xem mã đơn hàng (Số BH) đã tồn tại chưa
        const existingOrder = await prisma.order.findUnique({
            where: { orderCode: data.orderCode },
        });

        if (existingOrder) {
            return {
                success: false,
                error: `Mã đơn hàng (Số chứng từ) "${data.orderCode}" đã tồn tại trong hệ thống.`,
            };
        }

        // 3. Tự động tính toán SLA Deadline
        const createdAt = new Date();
        const slaDeadline = await calculateSlaDeadline(createdAt, data.orderType);

        // 4. nếu trạng thái thanh toán là PAID thì check ảnh
        let files: File[] = [];
        if (data.paymentStatus === PaymentStatus.AWAIT_APPROVAL) {
            if (formData instanceof FormData) {
                files = formData.getAll("files") as File[];
            }
            if (files.length === 0) {
                return {
                    success: false,
                    error: "Vui lòng tải lên ảnh minh chứng",
                };
            }

            // Kiểm tra dung lượng (tối đa 3MB)
            if (files.some((file) => file.size > 3 * 1024 * 1024)) {
                return {
                    success: false,
                    error: "Kích thước mỗi ảnh không được vượt quá 3MB sau khi nén",
                };
            }

            // Kiểm tra định dạng
            if (files.some((file) => {
                if (!file.type) {
                    const ext = file.name.split(".").pop()?.toLowerCase();
                    return !["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext || "");
                }
                return !["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(file.type);
            })) {
                return {
                    success: false,
                    error: "Chỉ chấp nhận định dạng ảnh JPEG, PNG, WebP, HEIC",
                };
            }
        }

        // 5. Chạy Prisma Transaction 

        const beforeCreateOrder: {
            orderId: number;
            orderCode: string;
            logId: number;
        } = await prisma.$transaction(async (tx) => {
            // Tạo đơn hàng
            const newOrder = await tx.order.create({
                data: {
                    orderCode: data.orderCode,
                    customerName: data.customerName,
                    orderType: data.orderType,
                    orderDelivery: data.orderDelivery,
                    salesNote: data.salesNote,
                    orderStatus: OrderStatus.CREATED,
                    paymentStatus: data.paymentStatus,
                    slaDeadline: slaDeadline,
                    createdById: userId,
                    createdAt: createdAt,
                },
                select: {
                    id: true,
                    orderCode: true,
                }
            });

            // Ghi nhận dòng trạng thái log đầu tiên (Audit Log & Status Log)
            const log = await tx.orderStatusLog.create({
                data: {
                    orderId: newOrder.id,
                    fromStatus: null,
                    toStatus: OrderStatus.CREATED,
                    fromPayment: null,
                    toPayment: data.paymentStatus,
                    note: "Khởi tạo đơn hàng từ hệ thống",
                    changedById: userId,
                    createdAt: createdAt,
                    typeNotification: TypeNotification.CREATE_ORDER, // FIX LỖI 5a
                },
                select: { id: true }
            });
            return {
                orderId: newOrder.id,
                orderCode: newOrder.orderCode,
                logId: log.id,
            };
        });

        // 6. Broadcast event order_update — FIX LỖI 2: await + isolated try/catch
        try {
            await broadcastOrderUpdate({
                orderId: beforeCreateOrder.orderId,
                orderCode: beforeCreateOrder.orderCode,
                creator: { id: userId, name: session?.user?.name || "" },
                createById: userId,
                typeNotification: TypeNotification.CREATE_ORDER,
                logId: beforeCreateOrder.logId,
            });
        } catch (broadcastErr) {
            console.error("[broadcast] Lỗi gửi thông báo tạo đơn realtime:", broadcastErr);
        }

        // 7. Upload files to supabase if AWAIT_APPROVAL
        if (data.paymentStatus === PaymentStatus.AWAIT_APPROVAL && files.length > 0) {
            try {
                const { nanoid } = await import("nanoid");
                const bucketName = "photos";

                for (let i = 0; i < files.length; i++) {
                    const file = files[i];
                    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
                    const filename = `confirm_receipt_payment_${nanoid(10)}_${i}.${ext}`;
                    const relativePath = `orders/${beforeCreateOrder.orderId}/${filename}`;

                    const buffer = Buffer.from(await file.arrayBuffer());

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

                    await prisma.deliveryPhoto.create({
                        data: {
                            orderId: beforeCreateOrder.orderId,
                            photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT,
                            filePath: publicUrl,
                            fileSize: file.size,
                            mimeType: file.type || contentType,
                            uploadedById: userId,
                        },
                    });
                }

                // Tách event thanh toán khỏi event tạo đơn. Một notification event
                // chỉ dùng một logId để dữ liệu realtime và dữ liệu sau reload giống nhau.
                const paymentLog = await prisma.orderStatusLog.create({
                    data: {
                        orderId: beforeCreateOrder.orderId,
                        fromStatus: OrderStatus.CREATED,
                        toStatus: OrderStatus.CREATED,
                        fromPayment: null,
                        toPayment: data.paymentStatus,
                        note: "Đã tải chứng từ và chuyển thanh toán sang chờ duyệt",
                        changedById: userId,
                        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
                    },
                    select: { id: true },
                });

                try {
                    await broadcastOrderUpdate({
                        orderId: beforeCreateOrder.orderId,
                        orderCode: beforeCreateOrder.orderCode,
                        creator: { id: userId, name: session?.user?.name || "" },
                        createById: userId,
                        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
                        logId: paymentLog.id,
                    });
                } catch (broadcastErr) {
                    console.error("[broadcast] Lỗi gửi thông báo payment realtime:", broadcastErr);
                }
            } catch (uploadErr) {
                console.error("Lỗi khi upload ảnh lúc tạo đơn:", uploadErr);
                // We do not fail the order creation if photo upload fails, but we log the error.
            }
        }

        // Refresh cache trang danh sách đơn hàng
        revalidatePath("/orders");

        return {
            success: true,
            orderId: beforeCreateOrder.orderId,
        };
    } catch (err: unknown) {
        console.error("Lỗi khi tạo đơn hàng:", err);
        return {
            success: false,
            error: "Đã xảy ra lỗi hệ thống khi tạo đơn hàng. Vui lòng thử lại sau.",
        };
    }
}

/**
 * Server Action để cập nhật trạng thái đơn hàng (Áp dụng cho mọi vai trò theo State Machine)
 */
export async function updateOrderStatusAction(formData: unknown) {
    const session = await auth();
    // 1. Double check permission
    // requirePermission(session, PERMISSIONS.ORDER.UPDATE_STATUS);


    // 2. Validate dữ liệu đầu vào bằng Zod
    const validated = updateOrderStatusSchema.safeParse(formData);
    if (!validated.success) {
        console.log("--*-- Error validation  --*--", validated.error.issues[0].message);
        return {
            success: false,
            error: validated.error.issues[0].message,
        };
    }

    // 2.1 Lấy thông tin liên quan đến đơn hàng hiện tại
    const data = validated.data;
    const userId = session!.user!.id;
    const userName = session!.user!.name! || "";
    const permissions = session!.user!.permissions;

    const order = await prisma.order.findUnique({
        where: { id: data.orderId },
    });

    if (!order) {
        return {
            success: false,
            error: "Không tìm thấy đơn hàng chỉ định.",
        };
    }

    // check quyền cập nhật thông tin 
    const hasUpdatePaymentPermission = hasPermission(session?.user?.permissions, PERMISSIONS.PAYMENT.UPDATE);
    const hasApprovePaymentPermission = hasPermission(session?.user?.permissions, PERMISSIONS.PAYMENT.APPROVE);
    const hasUpdateInforPermission = hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_INFOR);
    const hasUpdateDeliveryPersonPermission = hasUpdateInforPermission || hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY);

    // ========= main logic =========
    try {
        let isStatusChanging = undefined;
        let isPaymentChanging = undefined;
        let isDeliveryInfoChanging = undefined;
        let isDeliveryPersonChanging = undefined;

        // 1.check allowed status transition
        const resultStatusTransition = await checkAllowedStatusTransition(order, data, userId, permissions);
        if (resultStatusTransition.success === false) {
            return {
                success: false,
                error: resultStatusTransition.error,
            };
        }
        else {
            isStatusChanging = resultStatusTransition.isStatusChanging;
        }

        // 2 Kiểm tra phân quyền cập nhật thanh toán (payment:update HOẶC payment:approve)
        const resultPaymentTransition = await checkAllowedPaymentTransition(
            order,
            data,
            hasApprovePaymentPermission,
            hasUpdatePaymentPermission
        );
        if (resultPaymentTransition.success === false) {
            return {
                success: false,
                error: resultPaymentTransition.error,
            };
        }
        else {
            isPaymentChanging = resultPaymentTransition.isPaymentChanging;
        }

        // 3.1 Kiểm tra phân quyền cập nhật thông tin vận chuyển.
        const resultDeliveryTransition = await checkAllowedDeliveryInfoTransition(
            order, data,
            hasUpdateInforPermission,
            hasUpdateDeliveryPersonPermission
        );
        if (resultDeliveryTransition.success === false) {
            return {
                success: false,
                error: resultDeliveryTransition.error,
            };
        }
        else {
            isDeliveryInfoChanging = resultDeliveryTransition.isDeliveryInfoChanging;
            isDeliveryPersonChanging = resultDeliveryTransition.isDeliveryPersonChanging;
        }


        // 4. nếu thông tin cập nhật không thay đổi thì k cập nhật log.
        let typeNotification: TypeNotification | undefined = undefined;
        switch (true) {
            case isStatusChanging:
                typeNotification = TypeNotification.UPDATE_ORDER_STATUS;
                break;
            case isPaymentChanging:
                typeNotification = TypeNotification.UPDATE_PAYMENT_STATUS;
                break;
            case isDeliveryInfoChanging:
                typeNotification = TypeNotification.UPDATE_DELIVERY_INFO;
                break;
            case isDeliveryPersonChanging:
                typeNotification = TypeNotification.UPDATE_DELIVERY_PERSON;
                break;
            default:
                return {
                    success: false,
                    error: "Không có thông tin cập nhật!",
                };
        };

        // 6. Chạy Prisma Transaction vs broadcast event 
        const resultTransaction = await recordUpdateOrderEvent(
            order,
            data,
            { id: userId, name: userName },
            isStatusChanging,
            isPaymentChanging,
            isDeliveryInfoChanging,
            isDeliveryPersonChanging,
            typeNotification
        );
        if (resultTransaction.success === false) {
            return {
                success: false,
                error: resultTransaction.error,
            };
        }

        // 7. Refresh cache
        revalidatePath("/orders");
        revalidatePath(`/orders/${data.orderId}`);

        return {
            success: true,
            message: "Cập nhật trạng thái đơn thành công.🎉"
        };
    } catch (err: unknown) {
        console.error("--*-- ❌ Lỗi khi cập nhật đơn hàng (updateOrderStatusAction):\n", err);
        return {
            success: false,
            error: "Đã xảy ra lỗi hệ thống khi cập nhật trạng thái đơn. Vui lòng thử lại ❌",
        };
    }
}

// ================================================================================

/**
 * update order action basic infor
 */
export async function updateOrderBasicInforAction(formData: FormDataForEdit) {
    const session = await auth();
    // Kiểm tra quyền update đơn hàng
    requirePermission(session, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC);

    const orderIdRaw = formData.orderId;
    if (!orderIdRaw) {
        return { success: false, error: "Thiếu thông tin đơn hàng." };
    }

    const orderId = parseInt(orderIdRaw.toString(), 10);
    if (isNaN(orderId)) {
        return { success: false, error: "ID đơn hàng không hợp lệ." };
    }

    // nếu đổi sla thì tính lại sla
    const order = await prisma.order.findUnique({
        where: { id: orderId },
        select: {
            id: true,
            createdAt: true,
            slaDeadline: true,
            orderCode: true,
            orderStatus: true,
            customerName: true,
            orderType: true,
            orderDelivery: true,
            salesNote: true
        }
    });

    if (!order) {
        return { success: false, error: "Không tìm thấy đơn hàng." };
    }

    // nếu đổi sla thì tính lại sla
    let slaDeadline = order.slaDeadline;
    if (formData.orderType !== order.orderType) {
        slaDeadline = await calculateSlaDeadline(new Date(order.createdAt), formData.orderType);
    }

    try {
        // update thông tin cơ bản đơn hàng
        await prisma.order.update({
            where: { id: orderId },
            data: {
                orderCode: formData.orderCode,
                customerName: formData.customerName,
                orderType: formData.orderType,
                orderDelivery: formData.orderDelivery,
                salesNote: formData.salesNote,
                slaDeadline: slaDeadline,
            },
        });

        // Ghi nhận lịch sử thay đổi trạng thái (Status Log & Audit Log)
        const log = await prisma.orderStatusLog.create({
            data: {
                orderId: orderId,
                // ghi note những thông tin đã thay đổi, k ghi nếu k thay đổi
                note: [
                    "Cập nhật thông tin đơn hàng:",
                    formData.orderCode !== order.orderCode && `Mã đơn hàng: ${formData.orderCode}`,
                    formData.customerName !== order.customerName && `Khách hàng: ${formData.customerName}`,
                    formData.orderType !== order.orderType && `Loại đơn hàng: ${formData.orderType}`,
                    formData.orderDelivery !== order.orderDelivery && `Hình thức giao hàng: ${formData.orderDelivery}`,
                    formData.salesNote !== order.salesNote && `Ghi chú bán hàng: ${formData.salesNote}`,
                    new Date(slaDeadline).getTime() !== new Date(order.slaDeadline).getTime() && `Thời hạn giao hàng: ${formatDateTime(slaDeadline)}`
                ]
                    .filter(Boolean)
                    .join('\n'),
                changedById: session!.user!.id,
                fromStatus: null,
                toStatus: order.orderStatus,
                fromPayment: null,
                toPayment: null,
                oldDeliveryPersonId: null,
                newDeliveryPersonId: null,
                oldDeliveryAddress: null,
                newDeliveryAddress: null,
                oldVehicleInfo: null,
                newVehicleInfo: null,
                oldDispatchNote: null,
                newDispatchNote: null,
                typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO,
            },
            select: { id: true }
        });

        // broadcast event — FIX LỖI 2: await + isolated try/catch
        try {
            await broadcastOrderUpdate({
                orderId: order.id,
                orderCode: order.orderCode,
                creator: {
                    id: session!.user!.id,
                    name: session!.user!.name,
                },
                createById: session!.user!.id,
                typeNotification: TypeNotification.UPDATE_ORDER_BASIC_INFO,
                logId: log.id,
            });
        } catch (broadcastErr) {
            console.error("[broadcast] Lỗi gửi thông báo cập nhật cơ bản realtime:", broadcastErr);
        }

        // Refresh cache
        revalidatePath("/orders");
        revalidatePath(`/orders/${orderId}`);

        return { success: true };
    } catch (err: unknown) {
        console.error("Lỗi khi cập nhật thông tin cơ bản đơn hàng:", err);
        return {
            success: false,
            error: "Đã xảy ra lỗi hệ thống khi cập nhật thông tin cơ bản đơn hàng. Vui lòng thử lại.",
        };
    }
}

/**
 * Server Action để xóa một đơn hàng
 */
export async function deleteOrderAction(formData: FormData) {
    const session = await auth();
    // Kiểm tra quyền xóa đơn hàng
    requirePermission(session, PERMISSIONS.ORDER.DELETE);

    const orderIdRaw = formData.get("orderId");
    if (!orderIdRaw) {
        return { success: false, error: "Thiếu thông tin đơn hàng." };
    }

    const orderId = parseInt(orderIdRaw.toString(), 10);
    if (isNaN(orderId)) {
        return { success: false, error: "ID đơn hàng không hợp lệ." };
    }

    const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: { photos: true }
    });

    if (!order) {
        return { success: false, error: "Không tìm thấy đơn hàng." };
    }

    try {
        // xoá folder ảnh trong supabase 
        const folderPath = `orders/${orderId}`;

        const { error: deleteError } = await supabaseAdmin.storage
            .from("photos")
            .remove([folderPath]);

        if (deleteError) {
            console.error("Lỗi khi xóa folder ảnh:", deleteError);
            return {
                success: false,
                error: "Đã xảy ra lỗi hệ thống khi xóa folder ảnh. Vui lòng thử lại.",
            };
        }

        for (const photo of order.photos) {
            if (photo.filePath) {
                await deleteDeliveryPhotoAction(photo.id)
            }
        }

        // Tạo snapshot recipient và xóa order trong cùng transaction. Nếu delete
        // thất bại thì notification cũng rollback, tránh phát thông báo sai.
        const notificationRecipients = await prisma.$transaction(async (tx) => {
            const deleteLog = await tx.orderStatusLog.create({
                data: {
                    orderId,
                    fromStatus: order.orderStatus,
                    toStatus: order.orderStatus,
                    note: `Đơn hàng ${order.orderCode} đã bị xóa bởi ${session!.user!.name}`,
                    changedById: session!.user!.id,
                    typeNotification: TypeNotification.DELETE_ORDER,
                },
                select: { id: true },
            });

            const deleteUsers = await tx.user.findMany({
                where: {
                    isActive: true,
                    id: { not: session!.user!.id },
                    role: {
                        rolePermissions: {
                            some: {
                                permission: { code: PERMISSIONS.ORDER.UPDATE_INFOR },
                            },
                        },
                    },
                },
                select: { id: true },
            });

            const recipients = deleteUsers.length > 0
                ? await tx.userNotification.createManyAndReturn({
                    data: deleteUsers.map(({ id: recipientUserId }) => ({
                        userId: recipientUserId,
                        logId: deleteLog.id,
                        snapshotType: TypeNotification.DELETE_ORDER,
                        snapshotOrderCode: order.orderCode,
                        snapshotActorName: session!.user!.name,
                    })),
                    skipDuplicates: true,
                    select: { id: true, userId: true },
                })
                : [];

            // Cascade xóa log; FK SetNull giữ notification snapshot lại.
            await tx.order.delete({ where: { id: orderId } });
            return recipients;
        });

        // Chỉ phát realtime sau khi transaction xóa đơn đã commit thành công.
        try {
            await broadcastPersistedOrderUpdate({
                orderId: order.id,
                orderCode: order.orderCode,
                creator: {
                    id: session!.user!.id,
                    name: session!.user!.name
                },
                createById: order.createdById,
                typeNotification: TypeNotification.DELETE_ORDER,
                logId: undefined,
            }, notificationRecipients);
        } catch (broadcastErr) {
            console.error("[broadcast] Lỗi gửi thông báo xóa đơn realtime:", broadcastErr);
        }

        // Refresh cache trang danh sách đơn hàng
        revalidatePath("/orders");

        return {
            success: true
        };
    } catch (err: unknown) {
        console.error("Lỗi khi xóa đơn hàng:", err);
        return {
            success: false,
            error: "Đã xảy ra lỗi hệ thống khi xóa đơn hàng. Vui lòng thử lại sau.",
        };
    }
}
