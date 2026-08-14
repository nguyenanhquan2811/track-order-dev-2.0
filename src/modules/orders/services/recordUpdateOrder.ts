import { Order, OrderStatus, Prisma, TypeNotification } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { broadcastOrderUpdate } from "@/modules/realtime/actions";
import { calculateSlaDeadline } from "@/shared/utils/sla";
import type { UpdateOrderStatusInput } from "../types";
import {
    deriveOrderNotificationEvents,
    detectOrderChanges,
    hasAnyOrderChange,
    type OrderChangeSet,
} from "@/modules/notifications/events/orderEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import type { NotificationActor } from "@/modules/notifications/types";

/**
 * Tạo Prisma update data từ những nhóm thay đổi đã được xác định.
 * Function giữ từng nhóm field tường minh để dễ bổ sung nghiệp vụ sau này.
 */
async function buildOrderUpdateData(
    order: Order,
    input: UpdateOrderStatusInput,
    changes: OrderChangeSet,
): Promise<Prisma.OrderUpdateInput> {
    const updateData: Prisma.OrderUpdateInput = {};

    // 1. Cập nhật trạng thái đơn khi có thay đổi thực sự
    if (changes.statusChanged) {
        updateData.orderStatus = input.toStatus;
    }

    // 2. Tính lại SLA khi khôi phục đơn đã hủy về trạng thái đã tạo
    if (order.orderStatus === OrderStatus.CANCELLED && input.toStatus === OrderStatus.CREATED) {
        updateData.slaDeadline = await calculateSlaDeadline(new Date(), order.orderType);
    }

    // 3. Cập nhật trạng thái thanh toán độc lập với trạng thái đơn
    if (changes.paymentChanged && input.toPayment !== undefined) {
        updateData.paymentStatus = input.toPayment;
    }

    // 4. Cập nhật từng trường thông tin giao hàng đã được gửi lên
    if (changes.deliveryInfoChanged) {
        if (input.deliveryAddress !== undefined) {
            updateData.deliveryAddress = input.deliveryAddress;
        }
        if (input.vehicleInfo !== undefined) {
            updateData.vehicleInfo = input.vehicleInfo;
        }
        if (input.dispatchNote !== undefined) {
            updateData.dispatchNote = input.dispatchNote;
        }
    }

    // 5. Cập nhật người giao hàng riêng để không phụ thuộc delivery-info change
    if (changes.deliveryPersonChanged && input.deliveryPersonId !== undefined) {
        updateData.deliveryPerson = input.deliveryPersonId === null
            ? { disconnect: true }
            : { connect: { id: input.deliveryPersonId } };
    }

    return updateData;
}

/**
 * Ghi một audit log đại diện cho order mutation.
 * Các notification event chi tiết được lưu riêng và cùng trỏ về log này.
 */
async function createOrderUpdateLog(
    tx: Prisma.TransactionClient,
    order: Order,
    input: UpdateOrderStatusInput,
    actor: NotificationActor,
    changes: OrderChangeSet,
) {
    // 1. Xác định người giao hàng sau cập nhật để log có đủ old/new relation
    const newDeliveryPersonId = input.deliveryPersonId === undefined
        ? order.deliveryPersonId
        : input.deliveryPersonId;

    // 2. Chọn TypeNotification đầu tiên chỉ để tương thích audit UI cũ
    const primaryType = changes.statusChanged
        ? TypeNotification.UPDATE_ORDER_STATUS
        : changes.paymentChanged
            ? TypeNotification.UPDATE_PAYMENT_STATUS
            : changes.deliveryInfoChanged
                ? TypeNotification.UPDATE_DELIVERY_INFO
                : TypeNotification.UPDATE_DELIVERY_PERSON;

    // 3. Tạo log trong cùng transaction với order và notification deliveries
    return tx.orderStatusLog.create({
        data: {
            orderId: order.id,
            fromStatus: order.orderStatus,
            toStatus: input.toStatus,
            fromPayment: order.paymentStatus,
            toPayment: input.toPayment ?? order.paymentStatus,
            note: input.note,
            changedById: actor.id,
            oldDeliveryPersonId: order.deliveryPersonId,
            newDeliveryPersonId,
            oldDeliveryAddress: order.deliveryAddress,
            newDeliveryAddress: input.deliveryAddress ?? order.deliveryAddress,
            oldVehicleInfo: order.vehicleInfo,
            newVehicleInfo: input.vehicleInfo ?? order.vehicleInfo,
            oldDispatchNote: order.dispatchNote,
            newDispatchNote: input.dispatchNote ?? order.dispatchNote,
            typeNotification: primaryType,
        },
        select: { id: true },
    });
}

/**
 * Điều phối cập nhật order, audit log và notification pipeline.
 *
 * Luồng xử lý:
 * 1. Xác định thay đổi và build update data.
 * 2. Trong transaction: update order, ghi log, derive event và persist recipient.
 * 3. Sau commit: phát global refresh và personal realtime notification.
 */
export default async function recordUpdateOrderEvent(
    order: Order,
    input: UpdateOrderStatusInput,
    actor: NotificationActor,
) {
    // 1. Xác định độc lập tất cả nhóm dữ liệu đã thay đổi
    const changes = detectOrderChanges(order, input);

    if (!hasAnyOrderChange(changes)) {
        return {
            success: false,
            error: "Không có thông tin cập nhật!",
        };
    }

    // 2. Chuẩn bị update data trước khi mở transaction
    const updateData = await buildOrderUpdateData(order, input, changes);

    let committedResult;

    try {
        // 3. Cập nhật order và persist notification atomically
        committedResult = await prisma.$transaction(async (tx) => {
            // 3.1. Cập nhật order
            await tx.order.update({
                where: { id: order.id },
                data: updateData,
            });

            // 3.2. Ghi audit log đại diện cho lần cập nhật
            const log = await createOrderUpdateLog(tx, order, input, actor, changes);

            // 3.3. Chuyển tất cả thay đổi thành danh sách domain event chi tiết
            const eventDrafts = deriveOrderNotificationEvents({
                order,
                input,
                changes,
                actor,
                logId: log.id,
            });

            // 3.4. Resolve rule/permission và lưu inbox delivery trong transaction
            const recipients = await prepareOrderNotifications(tx, eventDrafts);

            return {
                logId: log.id,
                eventDrafts,
                recipients,
            };
        });

    } catch (error) {
        console.error("Lỗi khi cập nhật đơn hàng và notification:", error);
        return {
            success: false,
            error: "Cập nhật đơn hàng thất bại.❌",
        };
    }

    // 4. Phát realtime sau khi transaction đã commit thành công
    try {
        const primaryEvent = committedResult.eventDrafts[0];
        await broadcastOrderUpdate({
            orderId: order.id,
            orderCode: order.orderCode,
            creator: actor,
            createById: order.createdById,
            typeNotification: primaryEvent.typeNotification,
            logId: committedResult.logId,
        }, committedResult.recipients);
    } catch (broadcastError) {
        // Notification đã nằm trong inbox; realtime lỗi không được báo order update thất bại
        console.error("[broadcast] Lỗi gửi realtime sau khi cập nhật đơn:", broadcastError);
    }

    // 5. Trả success vì transaction nghiệp vụ đã commit thành công
    return {
        success: true,
        message: "Cập nhật đơn hàng và notification thành công ✅",
    };
}
