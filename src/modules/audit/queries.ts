import { prisma } from "@/infrastructure/db";
import { OrderStatus, PaymentStatus } from "@prisma/client";

/**
 * Lấy toàn bộ lịch sử log của hệ thống, có hỗ trợ filter theo orderCode.
 * Bao gồm: ai thay đổi, thuộc role nào, trước/sau trạng thái đơn, trước/sau thanh toán,
 * thay đổi shipper, địa chỉ, xe, ghi chú, thời điểm.
 */
export async function getAuditLogs(orderCode?: string) {
    const whereClause: any = {};

    if (orderCode && orderCode.trim().length > 0) {
        whereClause.order = {
            orderCode: {
                contains: orderCode.trim().toUpperCase(),
            },
        };
    }

    const logs = await prisma.orderStatusLog.findMany({
        where: whereClause,
        orderBy: { createdAt: "desc" },
        take: 200,
        include: {
            order: {
                select: {
                    id: true,
                    orderCode: true,
                    customerName: true,
                },
            },
            changedBy: {
                select: {
                    id: true,
                    name: true,
                    phone_number: true,
                    role: { select: { name: true, slug: true } },
                },
            },
            oldDeliveryPerson: { select: { id: true, name: true } },
            newDeliveryPerson: { select: { id: true, name: true } },
        },
    });

    return logs;
}

export type AuditLog = Awaited<ReturnType<typeof getAuditLogs>>[number];
