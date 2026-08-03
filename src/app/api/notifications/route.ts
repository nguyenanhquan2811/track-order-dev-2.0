import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/infrastructure/db";
import { auth } from "@/infrastructure/auth";
import { NotificationItem, OrderStatus, PaymentStatus, TypeNotification } from "@/modules/orders/types";

/** 
 * Lấy danh sách thông báo của user hiện tại
 * @param {NextRequest} req
 * @returns {NextResponse}
 * @throws {Error} Nếu có lỗi xảy ra
 * @throws {Error} Nếu user không có quyền
 * @throws {Error} Nếu có lỗi xảy ra khi fetch notification
 */
export async function GET(req: NextRequest) {
    try {
        const session = await auth();
        if (!session?.user?.id) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        const url = new URL(req.url);
        const limit = parseInt(url.searchParams.get("limit") || "10", 10);
        const cursor = url.searchParams.get("cursor");
        const userId = session.user.id;

        // lấy danh sách thông báo của user hiện tại dựa vào user id từ session trong bảng orderStatusLog và userNotification
        // bảng orderStatusLog là bảng chứa lịch sử thay đổi trạng thái đơn hàng
        // bảng userNotification là bảng chứa thông báo của user hiện tại
        const notifications = await prisma.userNotification.findMany({
            where: {
                userId: userId,
            },
            // limit + 1 để lấy dư 1 để kiểm tra hasNextPage
            take: limit + 1,
            // cursor là id của thông báo cuối cùng, dùng để phân trang
            // nếu có cursor thì skip 1 để không lấy lại thông báo cuối cùng
            ...(cursor ? { cursor: { id: parseInt(cursor, 10) }, skip: 1 } : {}),
            orderBy: { id: "desc" },

            // include table orderStatusLog
            include: {
                log: {
                    select: {
                        id: true,                               // id của log
                        orderId: true,                          // id của order
                        createdAt: true,                        // thời gian thay đổi trạng thái
                        order: {
                            select: {
                                orderCode: true                 // mã đơn hàng
                            }
                        },

                        toStatus: true,                         // trạng thái mới của order
                        toPayment: true,                        // trạng thái thanh toán mới của order
                        typeNotification: true,                 // loại thông báo
                        changedBy: {
                            select: { name: true }              // tên của người đã thay đổi trạng thái
                        },
                        oldDeliveryPerson: {
                            select: { name: true }              // tên của người giao hàng cũ
                        },
                        newDeliveryPerson: {
                            select: { name: true }              // tên của người giao hàng mới
                        },
                    }
                }
            }
        });

        let nextCursor: number | null = null;
        if (notifications.length > limit) {
            const nextItem = notifications.pop();
            nextCursor = nextItem!.id;
        }

        // Format lại payload để dễ dùng ở client
        const formatted: NotificationItem[] = notifications.map(n => ({
            notificationId: n.id,
            userId: n.userId,
            logId: n.log?.id ?? 0,                              // 0 khi log bị xóa (order deleted)
            isRead: n.isRead,
            createdAt: n.createdAt,
            creatorName: n.log?.changedBy?.name,

            // log có thể null khi order bị xóa
            orderId: n.log?.orderId ?? null,
            orderCode: n.log?.order?.orderCode ?? null,
            typeNotification: n.log?.typeNotification as TypeNotification | undefined,

            toStatus: (n.log?.toStatus ?? null) as OrderStatus | null,
            toPayment: (n.log?.toPayment ?? null) as PaymentStatus | null,
            oldDeliveryPersonName: n.log?.oldDeliveryPerson?.name ?? undefined,
            newDeliveryPersonName: n.log?.newDeliveryPerson?.name ?? undefined,
        }));

        // console.log("~~~~~ format from API GET method ", formatted);

        return NextResponse.json({
            data: formatted,
            nextCursor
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
