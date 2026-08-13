import { broadcastOrderUpdate } from "@/modules/realtime/actions";
import { Order, OrderStatus, TypeNotification } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { UpdateOrderStatusInput } from "../types";
import { calculateSlaDeadline } from "@/shared/utils/sla";


/** 
 * Ghi log vào bảng OrderStatusLog và broadcast tới các component listen
 * @param order 
 * @param data 
 * @param creator 
 * @param isStatusChanging 
 * @param isPaymentChanging 
 * @param isDeliveryInfoChanging 
 * @param isDeliveryPersonChanging 
 * 
 * @returns { success: boolean, error?: string, message?: string}
 */
export default async function recordUpdateOrderEvent(
    order: Order,
    data: UpdateOrderStatusInput,
    creator: { id: number; name: string },
    isStatusChanging?: boolean,
    isPaymentChanging?: boolean,
    isDeliveryInfoChanging?: boolean,
    isDeliveryPersonChanging?: boolean,
    typeNotification?: TypeNotification,
) {

    // 1. Chạy Prisma Transaction

    let logId: number;
    try {
        logId = await prisma.$transaction(async (tx) => {
            // 1: khởi tạo data update
            const updateData: Partial<Pick<
                Order,
                | "orderStatus"
                | "paymentStatus"
                | "slaDeadline"
                | "deliveryAddress"
                | "vehicleInfo"
                | "deliveryPersonId"
                | "dispatchNote"
            >> = {};

            // 2: nếu thay đổi trạng thái thì update trạng thái
            if (isStatusChanging === true) {
                updateData.orderStatus = data.toStatus;
            }

            // 3: nếu order.status === CANCELLED thì khi chuyển lại trạng thái đang soạn phải tính toán lại sla
            if (order.orderStatus === OrderStatus.CANCELLED && data.toStatus === OrderStatus.CREATED) {
                const slaDeadline = await calculateSlaDeadline(new Date(), order.orderType);
                updateData.slaDeadline = slaDeadline;
            }

            // cập nhật trạng thái thanh toán 
            if (isPaymentChanging === true) {
                updateData.paymentStatus = data.toPayment;
            }

            // cập nhật thông tin vận chuyển 
            if (isDeliveryInfoChanging === true || isDeliveryPersonChanging === true) {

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
            const log = await tx.orderStatusLog.create({
                data: {
                    orderId: data.orderId,
                    fromStatus: order.orderStatus,
                    toStatus: data.toStatus,
                    fromPayment: order.paymentStatus,
                    toPayment: data.toPayment || order.paymentStatus,
                    note: data.note,
                    changedById: creator.id,
                    oldDeliveryPersonId: order.deliveryPersonId,
                    newDeliveryPersonId: updateData.deliveryPersonId,
                    oldDeliveryAddress: order.deliveryAddress,
                    newDeliveryAddress: updateData.deliveryAddress,
                    oldVehicleInfo: order.vehicleInfo,
                    newVehicleInfo: updateData.vehicleInfo,
                    oldDispatchNote: order.dispatchNote,
                    newDispatchNote: updateData.dispatchNote,
                    typeNotification: typeNotification, // FIX LỖI 5b: typeNotification đã xác định từ caller
                },
                select: {
                    id: true,
                }
            });
            return log.id;
        });

    } catch (error) {
        console.error("Lỗi khi cập nhật đơn hàng (handleUpdateOrderPrismaTransaction): ", error);
        return {
            success: false,
            error: "Cập nhật đơn hàng thất bại.❌",
        };
    }

    // FIX LỖI 2 + 5b: Chỉ gọi MỘT LẦN broadcastOrderUpdate với đúng typeNotification.
    // Trước đây gọi tối đa 4 lần cho cùng logId → unique (userId, logId) → skip duplicates →
    // các broadcast sau có notificationId = undefined.
    // Nay typeNotification đã được xác định chính xác từ caller (actions.ts).
    if (typeNotification) {
        // FIX LỖI 2: await + isolated try/catch — lỗi broadcast không làm fail action
        try {
            await broadcastOrderUpdate({
                orderId: order.id,
                orderCode: order.orderCode,
                creator: {
                    id: creator.id,
                    name: creator.name
                },
                typeNotification,
                createById: order.createdById,
                logId,
            });
        } catch (broadcastErr) {
            console.error("[broadcast] Lỗi gửi thông báo cập nhật đơn hàng:", broadcastErr);
        }
    }

    return {
        success: true,
        message: "cập nhật DB và broadcast realtime thành công ✅",
    };
}
