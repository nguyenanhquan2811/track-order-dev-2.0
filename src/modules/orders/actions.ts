"use server";

import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { createOrderSchema, updateOrderStatusSchema } from "./schema";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import { isValidTransition, PAYMENT_LABELS } from "./transitions";
import { revalidatePath } from "next/cache";
import { hasPermission } from "@/permissions/guards";
import { Order, OrderDelivery, OrderStatus, OrderType, PhotoType } from "@prisma/client";
import { formatDateTime } from "@/shared/utils/data";
import { deleteDeliveryPhotoAction } from "../deliveries/actions";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { STATUS_LABELS } from "./transitions";



// check auth validation and permission when creating order 
// async function checkAuthValidation(formData: any, schema: any) {
//     // ======= auth ========= 
//     const session = await auth();
//     // 1. Double check permission phía Server
//     requirePermission(session, PERMISSIONS.ORDER.CREATE);

//     // 2. Validate dữ liệu đầu vào bằng Zod
//     const validated = schema.safeParse(formData);
//     if (!validated.success) {
//         return {
//             success: false,
//             error: validated.error.issues[0].message,
//         };
//     }
//     return {
//         success: true,
//         session,
//         validated
//     };
// }

// // handle update order with logic and guard
// async function handleupdateOrder(order: any, data: any, session: any) {
//     const userId = session!.user!.id;
//     await prisma.$transaction(async (tx) => {
//         const updateData: any = {
//             orderStatus: data.toStatus,
//         };

//         // Nếu có cập nhật trạng thái thanh toán
//         if (data.toPayment) {
//             updateData.paymentStatus = data.toPayment;
//         }

//         // Nếu là điều phối cập nhật thông tin vận chuyển
//         if (data.deliveryAddress !== undefined && data.deliveryAddress !== order.deliveryAddress) {
//             updateData.deliveryAddress = data.deliveryAddress;
//         }
//         if (data.vehicleInfo !== undefined && data.vehicleInfo !== order.vehicleInfo) {
//             updateData.vehicleInfo = data.vehicleInfo;
//         }
//         if (data.deliveryPersonId !== undefined && data.deliveryPersonId !== order.deliveryPersonId) {
//             updateData.deliveryPersonId = data.deliveryPersonId;
//         }
//         if (data.dispatchNote !== undefined && data.dispatchNote !== order.dispatchNote) {
//             updateData.dispatchNote = data.dispatchNote;
//         }

//         // Cập nhật đơn hàng
//         await tx.order.update({
//             where: { id: data.orderId },
//             data: updateData,
//         });

//         // Ghi nhận lịch sử thay đổi trạng thái (Status Log & Audit Log)
//         await tx.orderStatusLog.create({
//             data: {
//                 orderId: data.orderId,
//                 fromStatus: order.orderStatus,
//                 toStatus: data.toStatus,
//                 fromPayment: order.paymentStatus,
//                 toPayment: data.toPayment || order.paymentStatus,
//                 note: data.note || `Cập nhật trạng thái đơn hàng sang ${data.toStatus}`,
//                 changedById: userId,
//                 oldDeliveryPersonId: order.deliveryPersonId,
//                 newDeliveryPersonId: updateData.deliveryPersonId !== undefined ? updateData.deliveryPersonId : order.deliveryPersonId,
//                 oldDispatchNote: order.dispatchNote,
//                 newDispatchNote: updateData.dispatchNote !== undefined ? updateData.dispatchNote : order.dispatchNote,
//             },
//         });
//     });
// }

/**
 * Server Action để tạo mới một đơn hàng (chỉ dành cho Sales / Admin)
 */
export async function createOrderAction(formData: FormData | any) {
    const session = await auth();
    // 1. Double check permission phía Server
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

    // // check auth validate 
    // const validatedAuth = await checkAuthValidation(formData, createOrderSchema);
    // if (!validatedAuth.success) {
    //     return validatedAuth;
    // }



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
        if (data.paymentStatus === "PAID") {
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

        // 4. Chạy Prisma Transaction để đảm bảo tính toàn vẹn dữ liệu
        const order = await prisma.$transaction(async (tx) => {
            // Tạo đơn hàng
            const newOrder = await tx.order.create({
                data: {
                    orderCode: data.orderCode,
                    customerName: data.customerName,
                    orderType: data.orderType,
                    orderDelivery: data.orderDelivery,
                    salesNote: data.salesNote,
                    orderStatus: "CREATED",
                    paymentStatus: data.paymentStatus,
                    slaDeadline: slaDeadline,
                    createdById: userId,
                    createdAt: createdAt,
                },
            });

            // Ghi nhận dòng trạng thái log đầu tiên (Audit Log & Status Log)
            await tx.orderStatusLog.create({
                data: {
                    orderId: newOrder.id,
                    fromStatus: null,
                    toStatus: "CREATED",
                    fromPayment: null,
                    toPayment: data.paymentStatus,
                    note: "Khởi tạo đơn hàng từ hệ thống",
                    changedById: userId,
                    createdAt: createdAt,
                },
            });

            return newOrder;
        });

        // 5. Upload files to supabase if PAID
        if (data.paymentStatus === "PAID" && files.length > 0) {
            try {
                const { nanoid } = await import("nanoid");
                const bucketName = "photos";

                for (let i = 0; i < files.length; i++) {
                    const file = files[i];
                    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
                    const filename = `confirm_receipt_payment_${nanoid(10)}_${i}.${ext}`;
                    const relativePath = `orders/${order.id}/${filename}`;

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
                            orderId: order.id,
                            photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT,
                            filePath: publicUrl,
                            fileSize: file.size,
                            mimeType: file.type || contentType,
                            uploadedById: userId,
                        },
                    });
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
            orderId: order.id,
        };
    } catch (err: any) {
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
export async function updateOrderStatusAction(formData: any) {
    const session = await auth();
    // 1. Double check permission
    requirePermission(session, PERMISSIONS.ORDER.UPDATE_STATUS);

    // 2. Validate dữ liệu đầu vào bằng Zod
    const validated = updateOrderStatusSchema.safeParse(formData);
    if (!validated.success) {
        return {
            success: false,
            error: validated.error.issues[0].message,
        };
    }

    // 2.1 Lấy thông tin liên quan đến đơn hàng hiện tại
    const data = validated.data;
    const userId = session!.user!.id;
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
    const hasUpdatePayment = hasPermission(session?.user?.permissions, PERMISSIONS.PAYMENT.UPDATE);
    const hasUpdateInfor = hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_INFOR);
    const hasUpdateDeliveryPerson = hasUpdateInfor || hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY);

    // check sự thay đổi trạng thái đơn hàng
    const isStatusChanging = order.orderStatus !== data.toStatus;
    const isPaymentChanging = data.toPayment && order.paymentStatus !== data.toPayment;
    const isDeliveryPersonChanging = data.deliveryPersonId !== undefined && order.deliveryPersonId !== data.deliveryPersonId;
    const isDeliveryInfoChanging =
        (data.deliveryAddress !== undefined && order.deliveryAddress !== data.deliveryAddress) ||
        (data.vehicleInfo !== undefined && order.vehicleInfo !== data.vehicleInfo) ||
        (data.dispatchNote !== undefined && order.dispatchNote !== data.dispatchNote);

    // check allowed payment transition
    async function checkAllowedPaymentTransition() {
        try {
            // 1 check validate đơn hàng đã được thanh toán
            if (order?.paymentStatus === "PAID") {
                return {
                    success: false,
                    error: "Đơn hàng đã được thanh toán, không thể thay đổi trạng thái thanh toán.❌",
                }
            }

            // 2 check pass paid with image (nếu đang muốn thanh toán và không có ảnh trong DB trước đó thì báo lỗi)
            const isExistPassPaidWithImage = await prisma.deliveryPhoto.findFirst({
                where: {
                    orderId: data.orderId,
                    photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT
                }
            })
            // k được update thanh toán khi chưa có ảnh xác nhận thanh toán
            if (data.toPayment === "PAID" && !isExistPassPaidWithImage) {
                return {
                    success: false,
                    error: "Vui lòng upload ảnh chứng từ thanh toán trước khi cập nhật thanh toán.📸",
                }
            }
        } catch (err: any) {
            console.error("❌Lỗi khi check validate đơn hàng đã được thanh toán:\n", err);
            return {
                success: false,
                error: "Đã xảy ra lỗi hệ thống khi check validate đơn hàng đã được thanh toán. Vui lòng thử lại ❌",
            };
        }
        return;
    }

    // check allowed update delivery info transition
    // async function checkAllowedUpdateDeliveryInfoTransition() {
    //     // điều phối cập nhật từ điều phối sang đã soạn, address, vehicle , deliveryPersonId là thông tin bắc buộc

    //     return;
    // }

    async function checkAllowedDeliveryPersonTransition() {
        // báo lỗi nếu đang giao thì k đổi tài xế
        if (isDeliveryPersonChanging
            && order?.orderStatus === OrderStatus.DELIVERING
            && data.toStatus !== OrderStatus.PREPARED
        ) {
            return {
                success: false,
                error: "Bạn không được phép thay đổi tài xế khi đơn hàng đang trong quá trình giao hàng.❌",
            };
        }
        return;
    }
    // ========= main logic =========
    try {
        // 1.1 check đơn hàng khách đến lấy
        if (order.orderDelivery === "SELF_PICKUP") {
            if (data.toStatus === "DELIVERING") {
                return {
                    success: false,
                    error: "Khách đến lấy đơn này, vui lòng không giao hàng❌",
                };
            }
        }

        // 1.2 nếu đang muốn thay đổi trạng thái thì check isValidTransition (hàm này để check xem có quyền chuyển trạng thái không)
        if (isStatusChanging &&
            !isValidTransition(order.orderStatus, data.toStatus, order.orderDelivery, permissions)
        ) {
            return {
                success: false,
                error: `Không cho phép chuyển trạng thái từ "${STATUS_LABELS[order.orderStatus]}" sang "${STATUS_LABELS[data.toStatus]}" với vai trò của bạn.`,
            };
        }

        // 1.3 nếu có quyền nhưng k được gán giao hàng cho mình thì k được đổi sang trạng thái giao hàng
        const isDriver = order.deliveryPersonId === userId;
        if (
            isStatusChanging
            && (data.toStatus === OrderStatus.DELIVERING || data.toStatus === OrderStatus.DELIVERED)
            && !isDriver
        ) {
            return {
                success: false,
                error: "Bạn không phải tài xế được chỉ định nên không được phép giao hàng❌",
            };
        }

        // 1.4 trước khi chuyển sang đã soạn, cần kiểm tra xem đơn hàng đã nhập thông tin vận chuyển chưa, nếu chưa thì báo lỗi.
        if (data.toStatus === OrderStatus.PREPARED &&
            order?.orderStatus === OrderStatus.PREPARING &&
            hasUpdateInfor) {

            // nếu là giao hàng
            if (order?.orderDelivery === OrderDelivery.DELIVERY &&
                (!order?.deliveryAddress || !order?.vehicleInfo || !order?.deliveryPersonId)
            ) {
                return {
                    success: false,
                    error: (
                        !order?.deliveryAddress ? "Thiếu địa chỉ giao hàng." :
                            !order?.vehicleInfo ? "Thiếu thông tin xe vận chuyển." : "Thiếu người giao hàng."),
                };
            }

            // nếu là khách tự lấy
            if (order?.orderDelivery === OrderDelivery.SELF_PICKUP && !order?.deliveryPersonId) {
                return {
                    success: false,
                    error: "Thiếu người giao hàng.",
                };
            }
        }

        // 1.5 trước khi chuyển sang giao hàng, cần kiểm tra xem đơn hàng đã nhập ảnh vận chuyển chưa, nếu chưa thì báo lỗi.
        if (order?.orderStatus === OrderStatus.PREPARED &&
            data.toStatus === OrderStatus.DELIVERING &&
            order?.orderDelivery === OrderDelivery.DELIVERY) {
            const photos = await prisma.deliveryPhoto.findFirst({
                where: {
                    orderId: order.id,
                    photoType: PhotoType.BEFORE_DELIVERY
                }
            });

            if (photos === null) {
                return {
                    success: false,
                    error: "Bạn phải chụp ảnh nhận hàng trước khi giao hàng.❌",
                };
            }
        }

        // 1.6 trước khi chuyển sang đã giao hàng, cần kiểm tra xem đơn hàng đã nhập ảnh vận chuyển chưa, nếu chưa thì báo lỗi.
        if (data.toStatus === OrderStatus.DELIVERED) {
            const afterDeliveryPhoto = await prisma.deliveryPhoto.findFirst({
                where: {
                    orderId: order.id,
                    photoType: PhotoType.AFTER_DELIVERY
                }
            });
            const confirmReceiptPaymentPhoto = await prisma.deliveryPhoto.findFirst({
                where: {
                    orderId: order.id,
                    photoType: PhotoType.RECEIPT
                }
            });

            if (order.orderDelivery === OrderDelivery.DELIVERY && (!afterDeliveryPhoto || !confirmReceiptPaymentPhoto)) {
                return {
                    success: false,
                    error: "Bạn phải chụp ảnh giao hàng và ảnh xác nhận thanh toán trước khi hoàn thành giao hàng.❌",
                };
            }

            if (order.orderDelivery === OrderDelivery.SELF_PICKUP && !afterDeliveryPhoto) {
                return {
                    success: false,
                    error: "Bạn phải chụp ảnh giao hàng trước khi hoàn thành giao hàng.❌",
                };
            }
        }


        // 2 Kiểm tra phân quyền cập nhật thanh toán
        if (isPaymentChanging && !hasUpdatePayment) {
            return {
                success: false,
                error: "Bạn không được phép cập nhật trạng thái thanh toán.❌",
            };
        } else if (isPaymentChanging) {
            const result = await checkAllowedPaymentTransition();
            if (result?.success === false) {
                return result;
            }
        }

        // 3.1 Kiểm tra phân quyền cập nhật thông tin vận chuyển.
        if (isDeliveryInfoChanging && !hasUpdateInfor) {
            return {
                success: false,
                error: "Bạn không được phép cập nhật thông tin giao hàng.❌"
            };
        } else {
            // const result = await checkAllowedUpdateDeliveryInfoTransition();
            // if (result?.success === false) {
            //     return result;
            // }
        }

        // 3.2 check phân quyền thay đổi người giao hàng
        if (isDeliveryPersonChanging && !hasUpdateDeliveryPerson) {
            return {
                success: false,
                error: "Bạn không được phép thay đổi người giao hàng.❌"
            };
        } else if (isDeliveryPersonChanging) {
            const result = await checkAllowedDeliveryPersonTransition();
            if (result?.success === false) {
                return result;
            }
        }

        // 4. nếu thông tin cập nhật không thay đổi thì k cập nhật log.
        if (!isStatusChanging && !isPaymentChanging && !isDeliveryInfoChanging && !isDeliveryPersonChanging) {
            return {
                success: false,
                error: "Không có thông tin cập nhật!",
            };
        }

        // 5. Chạy Prisma Transaction
        await prisma.$transaction(async (tx) => {
            // 1: khởi tạo data update
            const updateData: any = {};

            // 2: nếu thay đổi trạng thái thì update trạng thái
            if (isStatusChanging) {
                updateData.orderStatus = data.toStatus;
            }

            // 3: nếu order.status === CANCELLED thì khi chuyển lại trạng thái đang soạn phải tính toán lại sla
            if (order.orderStatus === "CANCELLED" && data.toStatus === "CREATED") {
                const slaDeadline = await calculateSlaDeadline(new Date(), order.orderType);
                updateData.slaDeadline = slaDeadline;
            }

            // cập nhật trạng thái thanh toán 
            if (data.toPayment) {
                updateData.paymentStatus = data.toPayment;
            }

            // cập nhật thông tin vận chuyển
            if (isDeliveryInfoChanging || isDeliveryPersonChanging) {
                if (data.deliveryAddress !== undefined && data.deliveryAddress !== order.deliveryAddress) {
                    updateData.deliveryAddress = data.deliveryAddress;
                }
                if (data.vehicleInfo !== undefined && data.vehicleInfo !== order.vehicleInfo) {
                    updateData.vehicleInfo = data.vehicleInfo;
                }
                if (data.deliveryPersonId !== undefined && data.deliveryPersonId !== order.deliveryPersonId) {
                    updateData.deliveryPersonId = data.deliveryPersonId;
                }
                if (data.dispatchNote !== undefined && data.dispatchNote !== order.dispatchNote) {
                    updateData.dispatchNote = data.dispatchNote;
                }
            }

            // 4. Cập nhật đơn hàng lên database
            await tx.order.update({
                where: { id: data.orderId },
                data: updateData,
            });

            // 5: Ghi nhận lịch sử thay đổi trạng thái (Status Log & Audit Log)
            await tx.orderStatusLog.create({
                data: {
                    orderId: data.orderId,
                    fromStatus: order.orderStatus,
                    toStatus: data.toStatus,
                    fromPayment: order.paymentStatus,
                    toPayment: data.toPayment || order.paymentStatus,
                    note: data.note,
                    changedById: userId,
                    oldDeliveryPersonId: order.deliveryPersonId,
                    newDeliveryPersonId: updateData.deliveryPersonId !== undefined ? updateData.deliveryPersonId : order.deliveryPersonId,
                    oldDeliveryAddress: order.deliveryAddress,
                    newDeliveryAddress: updateData.deliveryAddress !== undefined ? updateData.deliveryAddress : order.deliveryAddress,
                    oldVehicleInfo: order.vehicleInfo,
                    newVehicleInfo: updateData.vehicleInfo !== undefined ? updateData.vehicleInfo : order.vehicleInfo,
                    oldDispatchNote: order.dispatchNote,
                    newDispatchNote: updateData.dispatchNote !== undefined ? updateData.dispatchNote : order.dispatchNote,
                },
            });
        });

        // 6. Refresh cache
        revalidatePath("/orders");
        revalidatePath(`/orders/${data.orderId}`);

        return {
            success: true,
            message: "Cập nhật trạng thái đơn thành công🎉"
        };
    } catch (err: any) {
        console.error("❌Lỗi khi cập nhật trạng thái đơn:\n", err);
        return {
            success: false,
            error: "Đã xảy ra lỗi hệ thống khi cập nhật trạng thái đơn. Vui lòng thử lại ❌",
        };
    }
}






interface FormDataForEdit {
    orderId: number;
    orderCode: string;
    customerName: string;
    orderType: OrderType,
    orderDelivery: OrderDelivery | undefined,
    salesNote: string | undefined
};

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
            createdAt: true,
            slaDeadline: true,
            orderCode: true,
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
        await prisma.orderStatusLog.create({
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
                    // Lưu ý: Đối với Date, nên so sánh bằng getTime() để chính xác tuyệt đối
                    new Date(slaDeadline).getTime() !== new Date(order.slaDeadline).getTime() && `Thời hạn giao hàng: ${formatDateTime(slaDeadline)}`
                ]
                    .filter(Boolean) // Xóa sạch các trường trả về 'false' (không thay đổi)
                    .join('\n'),
                changedById: session!.user!.id,
                fromStatus: "CREATED",
                toStatus: "CREATED",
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
            },
        });

        // Refresh cache
        revalidatePath("/orders");
        revalidatePath(`/orders/${orderId}`);

        return { success: true };
    } catch (err: any) {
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


        // xoá trạng thái log
        await prisma.orderStatusLog.deleteMany({
            where: { orderId: orderId }
        });

        // xoá đơn hàng
        // delete order where id = orderId
        await prisma.order.delete({
            where: { id: orderId }
        });

        // Refresh cache trang danh sách đơn hàng
        revalidatePath("/orders");

        return {
            success: true
        };
    } catch (err: any) {
        console.error("Lỗi khi xóa đơn hàng:", err);
        return {
            success: false,
            error: "Đã xảy ra lỗi hệ thống khi xóa đơn hàng. Vui lòng thử lại sau.",
        };
    }
}

