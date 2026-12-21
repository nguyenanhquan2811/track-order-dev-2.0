import { prisma } from "@/infrastructure/db";
import type { Prisma } from "@prisma/client";
import { AUDIT_LOG_PAGE_SIZE } from "./constants";

export { AUDIT_LOG_PAGE_SIZE };

const auditLogInclude = {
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
} satisfies Prisma.OrderStatusLogInclude;

function buildAuditWhere(search?: string): Prisma.OrderStatusLogWhereInput {
    const trimmed = search?.trim();
    if (!trimmed) return {};
    return {
        order: {
            OR: [
                { orderCode: { contains: trimmed.toUpperCase() } },
                { customerName: { contains: trimmed.toUpperCase() } },
            ],
        },
    };
}

/**
 * Lấy lịch sử thay đổi đơn hàng theo phân trang cursor (createdAt DESC, id DESC)
 * để tải nhanh trang đầu và tự động tải thêm khi cuộn.
 */
export async function getAuditLogsPage(options: {
    search?: string;
    cursor?: number;
    take?: number;
} = {}) {
    const take = Math.min(100, Math.max(1, options.take ?? AUDIT_LOG_PAGE_SIZE));
    const whereClause = buildAuditWhere(options.search);

    const anchor = options.cursor
        ? await prisma.orderStatusLog.findFirst({
              where: { AND: [whereClause, { id: options.cursor }] },
              select: { id: true, createdAt: true },
          })
        : null;

    const rows = await prisma.orderStatusLog.findMany({
        where: anchor
            ? {
                  AND: [
                      whereClause,
                      {
                          OR: [
                              { createdAt: { lt: anchor.createdAt } },
                              { createdAt: anchor.createdAt, id: { lt: anchor.id } },
                          ],
                      },
                  ],
              }
            : whereClause,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: take + 1,
        include: auditLogInclude,
    });

    const hasMore = rows.length > take;
    const logs = hasMore ? rows.slice(0, take) : rows;
    const nextCursor = hasMore ? logs.at(-1)?.id ?? null : null;

    return { logs, hasMore, nextCursor };
}

/**
 * Lấy toàn bộ lịch sử log gần nhất của hệ thống, có hỗ trợ filter theo orderCode.
 */
export async function getAuditLogs(search?: string) {
    const { logs } = await getAuditLogsPage({ search, take: 200 });
    return logs;
}

export type AuditLog = Awaited<ReturnType<typeof getAuditLogsPage>>["logs"][number];
export type SerializedAuditLog = Omit<AuditLog, "createdAt"> & { createdAt: string };
