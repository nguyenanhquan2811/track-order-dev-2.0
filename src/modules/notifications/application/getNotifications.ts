import "server-only";

import { TypeNotification } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import type { NotificationItem } from "@/modules/orders/types";
import type { NotificationEventSnapshot } from "../types";
import { buildNotificationPresentation } from "../presentation";
import type { Actor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { buildNotificationTargetUrl } from "../target";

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
  actor: Actor,
  input: { limit?: number; cursor?: number } = {},
): Promise<NotificationPageResult> {
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.NOTIFICATION.INBOX_VIEW, undefined).allowed) {
    throw new Error("Bạn không có quyền xem thông báo.");
  }
  const query = NotificationPageSchema.parse(input);
  const [rows, totalUnread] = await Promise.all([
    prisma.userNotification.findMany({
      where: { userId: actor.id },
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: { id: "desc" },
      select: {
        id: true,
        userId: true,
        isRead: true,
        createdAt: true,
        snapshotType: true,
        snapshotOrderCode: true,
        snapshotActorName: true,
        event: { select: { id: true, eventCode: true, typeNotification: true, snapshot: true } },
        log: {
          select: {
            id: true,
            orderId: true,
            order: { select: { orderCode: true } },
            fromStatus: true,
            toStatus: true,
            fromPayment: true,
            toPayment: true,
            note: true,
            typeNotification: true,
            changedBy: { select: { name: true } },
            oldDeliveryPerson: { select: { name: true } },
            newDeliveryPerson: { select: { name: true } },
            oldDeliveryAddress: true,
            newDeliveryAddress: true,
            oldVehicleInfo: true,
            newVehicleInfo: true,
            oldDispatchNote: true,
            newDispatchNote: true,
          },
        },
      },
    }),
    prisma.userNotification.count({ where: { userId: actor.id, isRead: false } }),
  ]);

  const pageRows = rows.slice(0, query.limit);
  const nextCursor = rows.length > query.limit ? pageRows.at(-1)?.id ?? null : null;
  const data: NotificationItem[] = pageRows.map((notification) => {
    const snapshot = notification.event?.snapshot as Partial<NotificationEventSnapshot> | null;
    const orderId = snapshot?.orderId ?? notification.log?.orderId ?? 0;
    const orderCode = snapshot?.orderCode
      ?? notification.log?.order?.orderCode
      ?? notification.snapshotOrderCode
      ?? "Đơn hàng";
    const presentationSnapshot: NotificationEventSnapshot = {
      orderId,
      orderCode,
      actorName: snapshot?.actorName ?? notification.log?.changedBy?.name ?? notification.snapshotActorName ?? "Hệ thống",
      customerName: snapshot?.customerName,
      deliveryAddress: snapshot?.deliveryAddress,
      currentDeliveryPersonName: snapshot?.currentDeliveryPersonName,
      actorType: snapshot?.actorType,
      fromStatus: snapshot?.fromStatus ?? notification.log?.fromStatus,
      fromPayment: snapshot?.fromPayment ?? notification.log?.fromPayment,
      changeNote: snapshot?.changeNote ?? notification.log?.note,
      oldDeliveryAddress: snapshot?.oldDeliveryAddress ?? notification.log?.oldDeliveryAddress,
      newDeliveryAddress: snapshot?.newDeliveryAddress ?? notification.log?.newDeliveryAddress,
      oldVehicleInfo: snapshot?.oldVehicleInfo ?? notification.log?.oldVehicleInfo,
      newVehicleInfo: snapshot?.newVehicleInfo ?? notification.log?.newVehicleInfo,
      oldDispatchNote: snapshot?.oldDispatchNote ?? notification.log?.oldDispatchNote,
      newDispatchNote: snapshot?.newDispatchNote ?? notification.log?.newDispatchNote,
      toStatus: snapshot?.toStatus ?? notification.log?.toStatus ?? null,
      toPayment: snapshot?.toPayment ?? notification.log?.toPayment ?? null,
      oldDeliveryPersonName: snapshot?.oldDeliveryPersonName ?? notification.log?.oldDeliveryPerson?.name ?? null,
      newDeliveryPersonName: snapshot?.newDeliveryPersonName ?? notification.log?.newDeliveryPerson?.name ?? null,
      complaintId: snapshot?.complaintId,
      complaintCode: snapshot?.complaintCode,
      rootOrderId: snapshot?.rootOrderId,
      rootOrderCode: snapshot?.rootOrderCode,
      complaintStatus: snapshot?.complaintStatus,
      complaintResolution: snapshot?.complaintResolution,
      cancellationReason: snapshot?.cancellationReason,
    };
    const typeNotification = (
      notification.event?.typeNotification ?? notification.log?.typeNotification ?? notification.snapshotType
    ) as TypeNotification | undefined;
    return {
      notificationId: notification.id,
      userId: notification.userId,
      eventId: notification.event?.id,
      eventCode: notification.event?.eventCode,
      logId: notification.log?.id ?? 0,
      isRead: notification.isRead,
      createdAt: notification.createdAt,
      creatorName: presentationSnapshot.actorName,
      orderId: orderId || null,
      orderCode,
      typeNotification,
      targetUrl: buildNotificationTargetUrl({
        eventCode: notification.event?.eventCode,
        typeNotification,
        orderId: orderId || null,
        orderCode,
        complaintId: snapshot?.complaintId,
        rootOrderId: snapshot?.rootOrderId,
      }),
      toStatus: presentationSnapshot.toStatus,
      toPayment: presentationSnapshot.toPayment,
      oldDeliveryPersonName: presentationSnapshot.oldDeliveryPersonName ?? undefined,
      newDeliveryPersonName: presentationSnapshot.newDeliveryPersonName ?? undefined,
      // Người đang mở inbox chính là recipient; không dùng permissions của event actor.
      presentation: buildNotificationPresentation(
        notification.event?.eventCode,
        presentationSnapshot,
        actor.permissions,
      ),
    };
  });
  return { data, nextCursor, totalUnread };
}
