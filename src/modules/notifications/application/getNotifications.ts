import "server-only";

import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import type { NotificationItem } from "@/modules/orders/types";

const NotificationPageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.coerce.number().int().positive().optional(),
});

export interface NotificationPageResult {
  data: NotificationItem[];
  nextCursor: number | null;
  totalUnread: number;
}

export async function getNotificationPage(
  userId: number,
  input: { limit?: number; cursor?: number } = {},
): Promise<NotificationPageResult> {
  const query = NotificationPageSchema.parse(input);
  const [rows, totalUnread] = await Promise.all([
    prisma.userNotification.findMany({
      where: { userId },
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: { id: "desc" },
      include: {
        event: { select: { id: true, eventCode: true, typeNotification: true, snapshot: true } },
        log: {
          select: {
            id: true,
            orderId: true,
            order: { select: { orderCode: true } },
            toStatus: true,
            toPayment: true,
            typeNotification: true,
            changedBy: { select: { name: true } },
            oldDeliveryPerson: { select: { name: true } },
            newDeliveryPerson: { select: { name: true } },
          },
        },
      },
    }),
    prisma.userNotification.count({ where: { userId, isRead: false } }),
  ]);

  const pageRows = rows.slice(0, query.limit);
  const nextCursor = rows.length > query.limit ? pageRows.at(-1)?.id ?? null : null;
  const data: NotificationItem[] = pageRows.map((notification) => {
    const snapshot = notification.event?.snapshot as {
      orderId?: number;
      orderCode?: string;
      actorName?: string;
      toStatus?: OrderStatus | null;
      toPayment?: PaymentStatus | null;
      oldDeliveryPersonName?: string | null;
      newDeliveryPersonName?: string | null;
    } | null;
    return {
      notificationId: notification.id,
      userId: notification.userId,
      eventId: notification.event?.id,
      eventCode: notification.event?.eventCode,
      logId: notification.log?.id ?? 0,
      isRead: notification.isRead,
      createdAt: notification.createdAt,
      creatorName: snapshot?.actorName ?? notification.log?.changedBy?.name ?? notification.snapshotActorName,
      orderId: snapshot?.orderId ?? notification.log?.orderId ?? null,
      orderCode: snapshot?.orderCode ?? notification.log?.order?.orderCode ?? notification.snapshotOrderCode,
      typeNotification: (
        notification.event?.typeNotification ?? notification.log?.typeNotification ?? notification.snapshotType
      ) as TypeNotification | undefined,
      toStatus: snapshot?.toStatus ?? notification.log?.toStatus ?? null,
      toPayment: snapshot?.toPayment ?? notification.log?.toPayment ?? null,
      oldDeliveryPersonName: snapshot?.oldDeliveryPersonName ?? notification.log?.oldDeliveryPerson?.name,
      newDeliveryPersonName: snapshot?.newDeliveryPersonName ?? notification.log?.newDeliveryPerson?.name,
    };
  });
  return { data, nextCursor, totalUnread };
}
