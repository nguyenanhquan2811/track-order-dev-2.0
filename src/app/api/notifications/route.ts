import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/infrastructure/db";
import { auth } from "@/infrastructure/auth";
import { NotificationItem, OrderStatus, PaymentStatus, TypeNotification } from "@/modules/orders/types";

/** 
 * Lấy danh sách thông báo của user hiện tại
 * @param {NextRequest} req
 * @returns {NextResponse}
 */
export async function GET(req: NextRequest) {
    try {
        const session = await auth();
        if (!session?.user?.id) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        const url = new URL(req.url);
        const userId = session.user.id;

        // Validate và clamp limit vào [1, 50]
        const rawLimit = parseInt(url.searchParams.get("limit") || "10", 10);
        const limit = isNaN(rawLimit) || rawLimit < 1 ? 10 : Math.min(rawLimit, 50);

        // Validate cursor: phải là số nguyên dương hợp lệ
        const rawCursor = url.searchParams.get("cursor");
        const cursorId = rawCursor ? parseInt(rawCursor, 10) : null;
        const cursor = cursorId && cursorId > 0 && !isNaN(cursorId) ? cursorId : null;

        // Chạy song song: lấy notifications và đếm tổng unread
        const [notifications, totalUnread] = await Promise.all([
            prisma.userNotification.findMany({
                where: { userId },
                take: limit + 1,
                // Prisma bao gồm chính cursor row, nên cần skip để không lặp lại
                // phần tử cuối của trang trước.
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
                orderBy: { id: "desc" },
                include: {
                    log: {
                        select: {
                            id: true,
                            orderId: true,
                            createdAt: true,
                            order: {
                                select: { orderCode: true }
                            },
                            toStatus: true,
                            toPayment: true,
                            typeNotification: true,
                            changedBy: {
                                select: { name: true }
                            },
                            oldDeliveryPerson: {
                                select: { name: true }
                            },
                            newDeliveryPerson: {
                                select: { name: true }
                            },
                        }
                    }
                }
            }),
            // Đếm tổng unread thực tế trong DB (không phụ thuộc số item đã load)
            prisma.userNotification.count({
                where: { userId, isRead: false }
            }),
        ]);

        // FIX LỖI 1: nextCursor = ID của item CUỐI CÙNG THỰC SỰ trả về (không phải item bị pop)
        let nextCursor: number | null = null;
        let resultNotifications = notifications;

        if (notifications.length > limit) {
            // Có item dư → còn trang tiếp theo
            resultNotifications = notifications.slice(0, limit);
            // cursor = ID của item cuối trong danh sách trả về
            nextCursor = resultNotifications[resultNotifications.length - 1].id;
        }

        // Format payload — đọc snapshot fields khi log đã bị xóa (logId = null)
        const formatted: NotificationItem[] = resultNotifications.map(n => ({
            notificationId: n.id,
            userId: n.userId,
            logId: n.log?.id ?? 0,
            isRead: n.isRead,
            createdAt: n.createdAt,

            // Ưu tiên dữ liệu từ log (nếu còn), fallback về snapshot fields
            creatorName: n.log?.changedBy?.name ?? n.snapshotActorName ?? undefined,
            orderId: n.log?.orderId ?? null,
            orderCode: n.log?.order?.orderCode ?? n.snapshotOrderCode ?? null,
            typeNotification: (n.log?.typeNotification ?? n.snapshotType) as TypeNotification | undefined,

            toStatus: (n.log?.toStatus ?? null) as OrderStatus | null,
            toPayment: (n.log?.toPayment ?? null) as PaymentStatus | null,
            oldDeliveryPersonName: n.log?.oldDeliveryPerson?.name ?? undefined,
            newDeliveryPersonName: n.log?.newDeliveryPerson?.name ?? undefined,
        }));

        return NextResponse.json({
            data: formatted,
            nextCursor,
            totalUnread,
        });
    } catch (error) {
        console.error("Error fetching notifications:", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}

// Đánh dấu thông báo đã đọc (hoặc đọc tất cả)
export async function PATCH(req: NextRequest) {
    try {
        const session = await auth();
        if (!session?.user?.id) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        const body = await req.json();
        const { notificationId, markAll } = body;

        if (markAll) {
            await prisma.userNotification.updateMany({
                where: { userId: session.user.id, isRead: false },
                data: { isRead: true, readAt: new Date() }
            });
            return NextResponse.json({ success: true, message: "Marked all as read" });
        }

        if (notificationId) {
            await prisma.userNotification.update({
                where: { id: notificationId, userId: session.user.id },
                data: { isRead: true, readAt: new Date() }
            });
            return NextResponse.json({ success: true });
        }

        return NextResponse.json({ error: "Bad Request" }, { status: 400 });
    } catch (error) {
        console.error("Error updating notifications:", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
