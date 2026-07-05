import { prisma } from "@/infrastructure/db";
// import { OrderStatus } from "@prisma/client";
import { DeliveryOrder, DeliveryFilterParams } from "./types";

/**
 * Lấy danh sách đơn hàng được gán cho Delivery person hiện tại.
 * Row-level security: chỉ thấy đơn có deliveryPersonId = userId
 * Tự động loại trừ trạng thái DELIVERED và CANCELLED (theo yêu cầu delivery group)
 */
export async function getMyDeliveries(
    userId: number,
    filters?: DeliveryFilterParams
): Promise<DeliveryOrder[]> {
    const where: any = {
        deliveryPersonId: userId,
        orderStatus: {
            notIn: ["DELIVERED", "CANCELLED"],
        },
    };

    if (filters?.status) {
        where.orderStatus = filters.status;
    }

    if (filters?.search) {
        where.OR = [
            { orderCode: { contains: filters.search, mode: "insensitive" } },
            { customerName: { contains: filters.search, mode: "insensitive" } },
        ];
    }

    const orders = await prisma.order.findMany({
        where,
        include: {
            deliveryPerson: {
                select: { id: true, name: true, phone_number: true },
            },
            photos: true,
        },
        orderBy: { createdAt: "desc" },
    });

    return orders as DeliveryOrder[];
}

/**
 * Lấy tất cả đơn hàng (cho coordinator - không filter theo deliveryPersonId).
 * Dùng cho nhóm có quyền coordinator.
 * Tự động loại trừ trạng thái DELIVERING và DELIVERED (theo yêu cầu coordinator group).
 */
export async function getAllDeliveriesForCoordinator(
    filters?: DeliveryFilterParams
): Promise<DeliveryOrder[]> {
    const where: any = {
        orderStatus: {
            notIn: ["DELIVERING", "DELIVERED"],
        },
    };

    if (filters?.status) {
        where.orderStatus = filters.status;
    }

    if (filters?.search) {
        where.OR = [
            { orderCode: { contains: filters.search, mode: "insensitive" } },
            { customerName: { contains: filters.search, mode: "insensitive" } },
        ];
    }

    const orders = await prisma.order.findMany({
        where,
        include: {
            deliveryPerson: {
                select: { id: true, name: true, phone_number: true },
            },
            photos: true,
        },
        orderBy: { createdAt: "desc" },
    });

    return orders as DeliveryOrder[];
}

/**
 * Lấy tất cả đơn hàng (cho payment view - không filter theo deliveryPersonId).
 * Dùng cho nhóm có quyền payment:view.
 */
export async function getAllDeliveriesForPayment(
    filters?: DeliveryFilterParams
): Promise<DeliveryOrder[]> {
    const where: any = {};

    if (filters?.status) {
        where.orderStatus = filters.status;
    }

    if (filters?.search) {
        where.OR = [
            { orderCode: { contains: filters.search, mode: "insensitive" } },
            { customerName: { contains: filters.search, mode: "insensitive" } },
        ];
    }

    const orders = await prisma.order.findMany({
        where,
        include: {
            deliveryPerson: {
                select: { id: true, name: true, phone_number: true },
            },
            photos: true,
        },
        orderBy: { createdAt: "desc" },
    });

    return orders as DeliveryOrder[];
}

/**
 * Lấy chi tiết một đơn hàng (chỉ nếu được gán cho user hiện tại)
 */
export async function getDeliveryById(
    orderId: number,
    userId: number
): Promise<DeliveryOrder | null> {
    // 
    const order = await prisma.order.findFirst({
        where: {
            id: orderId,
            deliveryPersonId: userId, // Row-level security
        },
        include: {
            deliveryPerson: {
                select: { id: true, name: true, phone_number: true },
            },
            photos: true,
            statusLogs: {
                include: {
                    changedBy: { select: { id: true, name: true } },
                },
                orderBy: { createdAt: "asc" },
            },
        },
    });

    return order as DeliveryOrder | null;
}
