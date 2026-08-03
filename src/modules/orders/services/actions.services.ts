'use server';

import {
    isValidTransition,
    STATUS_LABELS,
} from "../transitions";
import { UpdateOrderStatusInput } from "../types";
import {
    Order,
    OrderStatus,
    PaymentStatus,
    OrderDelivery,
    PhotoType
} from "@prisma/client";

import { prisma } from "@/infrastructure/db";


/**
 * check logic thay đổi trạng thái giao hàng
 * @param order
 * @param data
 * @param userId
 * @param permissions
 * @returns Promise<{ 
 *   success: boolean; 
 *   error?: string; 
 *   isStatusChanging?: boolean 
 * }> 
 */
export async function checkAllowedStatusTransition(
    order: Order,
    data: UpdateOrderStatusInput,
    userId: number,
    permissions: string[],
) {

    const isStatusChanging = order.orderStatus !== data.toStatus;

    if (!isStatusChanging) {
        return {
            success: true,
            isStatusChanging
        };
    }

    // 1.1 check đơn hàng khách đến lấy
    if (order.orderDelivery === OrderDelivery.SELF_PICKUP) {
        if (data.toStatus === OrderStatus.DELIVERING) {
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
            error: `Không cho phép chuyển trạng thái từ "${STATUS_LABELS[order.orderStatus]}" đến "${STATUS_LABELS[data.toStatus]}" với vai trò của bạn.`,
        };
    }

    // 1.3 nếu có quyền giao hàng nhưng k được gán đơn thì k được đổi sang trạng thái giao hàng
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
        order.orderStatus === OrderStatus.PREPARING) {

        // nếu là giao hàng
        if (order.orderDelivery === OrderDelivery.DELIVERY &&
            (!order.deliveryAddress || !order.vehicleInfo || !order.deliveryPersonId)
        ) {
            return {
                success: false,
                error: (
                    !order.deliveryAddress ? "Thiếu địa chỉ giao hàng." :
                        !order.vehicleInfo ? "Thiếu thông tin xe vận chuyển." : "Thiếu người giao hàng."),
            };
        }

        // nếu là khách tự lấy
        if (order.orderDelivery === OrderDelivery.SELF_PICKUP && !order.deliveryPersonId) {
            return {
                success: false,
                error: "Thiếu người giao hàng.",
            };
        }
    }

    // 1.5 trước khi chuyển sang giao hàng, cần kiểm tra xem đơn hàng đã nhập ảnh vận chuyển chưa, nếu chưa thì báo lỗi.
    if (order.orderStatus === OrderStatus.PREPARED &&
        data.toStatus === OrderStatus.DELIVERING &&
        order.orderDelivery === OrderDelivery.DELIVERY) {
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

    return {
        success: true,
        isStatusChanging
    };
}

/**
 * check allowed payment transition
 * @param order
 * @param data
 * @param hasApprovePaymentPermission
 * @param hasUpdatePaymentPermission
 * @returns Promise<{ 
 *   success: boolean; 
 *   error?: string; 
 *   isPaymentChanging?: boolean 
 * }> 
 */
export async function checkAllowedPaymentTransition(
    order: Order,
    data: UpdateOrderStatusInput,
    hasApprovePaymentPermission: boolean,
    hasUpdatePaymentPermission: boolean,
) {
    const isPaymentChanging = data.toPayment !== undefined && data.toPayment !== order.paymentStatus;

    if (!isPaymentChanging) {
        return {
            success: true,
            isPaymentChanging
        };
    }

    if (isPaymentChanging && !hasUpdatePaymentPermission && !hasApprovePaymentPermission) {
        return {
            success: false,
            error: "Bạn không được phép cập nhật trạng thái thanh toán.❌",
        };
    }

    try {
        // 1 check: đã PAID thì khoá, không cho đổi nữa
        if (order.paymentStatus === PaymentStatus.PAID) {
            return {
                success: false,
                error: "Đơn hàng đã được thanh toán, không thể thay đổi trạng thái thanh toán.❌",
            }
        }

        // 2 check: chỉ Kế toán (payment:approve) mới được duyệt AWAIT_APPROVAL → PAID
        if (data.toPayment === PaymentStatus.PAID && !hasApprovePaymentPermission) {
            return {
                success: false,
                error: "Chỉ kế toán mới được phép duyệt thanh toán thành công.❌",
            }
        }

        // 3 check: duyệt PAID chỉ được từ AWAIT_APPROVAL
        // if (data.toPayment === "PAID" && order?.paymentStatus !== "AWAIT_APPROVAL") {
        //     return {
        //         success: false,
        //         error: "Chỉ được duyệt thanh toán khi đơn đang ở trạng thái chờ duyệt.❌",
        //     }
        // }

        // 4 check: Sales (payment:update nhưng không có payment:approve) 
        // không được chuyển sang PAID
        if (!hasApprovePaymentPermission &&
            data.toPayment === PaymentStatus.PAID) {
            return {
                success: false,
                error: "Bạn không có quyền cập nhật trạng thái thanh toán thành công.❌",
            }
        }

        // 5 check: PAID bắt buộc có ảnh chứng từ thanh toán
        if (data.toPayment === PaymentStatus.PAID) {
            const isExistPassPaidWithImage = await prisma.deliveryPhoto.findFirst({
                where: {
                    orderId: data.orderId,
                    photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT
                }
            })
            if (!isExistPassPaidWithImage) {
                return {
                    success: false,
                    error: "Vui lòng upload ảnh chứng từ thanh toán trước khi duyệt thanh toán.📸",
                }
            }
        }

    } catch (err: any) {
        console.error("❌Lỗi khi check validate đơn hàng đã được thanh toán:\n", err);
        return {
            success: false,
            error: "Đã xảy ra lỗi hệ thống khi check validate đơn hàng đã được thanh toán. Vui lòng thử lại ❌",
        };
    }
    return {
        success: true,
        isPaymentChanging,
    };
}

/**
 * check logic thay đổi thông tin giao hàng
 * @param order
 * @param data
 * @param hasUpdateInforPermission
 * @param hasUpdateDeliveryPersonPermission
 * @returns Promise<{ 
 *   success: boolean; 
 *   error?: string; 
 *   isDeliveryInfoChanging?: boolean; 
 *   isDeliveryPersonChanging?: boolean 
 * }> 
 */
export async function checkAllowedDeliveryInfoTransition(
    order: Order,
    data: UpdateOrderStatusInput,
    hasUpdateInforPermission: boolean,
    hasUpdateDeliveryPersonPermission: boolean,
) {
    const isDeliveryPersonChanging = data.deliveryPersonId !== undefined && order.deliveryPersonId !== data.deliveryPersonId;
    const isDeliveryInfoChanging =
        (data.deliveryAddress !== undefined && order.deliveryAddress !== data.deliveryAddress) ||
        (data.vehicleInfo !== undefined && order.vehicleInfo !== data.vehicleInfo) ||
        (data.dispatchNote !== undefined && order.dispatchNote !== data.dispatchNote);

    if (!isDeliveryInfoChanging && !isDeliveryPersonChanging) {
        return {
            success: true,
            isDeliveryInfoChanging,
            isDeliveryPersonChanging
        };
    }

    // check phân quyền cập nhật thông tin giao hàng
    if (isDeliveryInfoChanging && !hasUpdateInforPermission) {
        return {
            success: false,
            error: "Bạn không được phép cập nhật thông tin giao hàng.❌"
        };
    }

    // check phân quyền thay đổi người giao hàng
    if (isDeliveryPersonChanging && !hasUpdateDeliveryPersonPermission) {
        return {
            success: false,
            error: "Bạn không được phép thay đổi người giao hàng.❌"
        };
    }

    // báo lỗi nếu đang giao thì k đổi tài xế
    if (isDeliveryPersonChanging
        && order.orderStatus === OrderStatus.DELIVERING
        && data.toStatus !== OrderStatus.PREPARED
    ) {
        return {
            success: false,
            error: "Bạn không được phép thay đổi tài xế khi đơn hàng đang trong quá trình giao hàng.❌",
        };
    }
    return {
        success: true,
        isDeliveryInfoChanging,
        isDeliveryPersonChanging
    };
}