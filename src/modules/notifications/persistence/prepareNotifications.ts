import { Prisma } from "@prisma/client";
import { resolveNotificationRecipientIds } from "../recipients/resolveRecipients";
import type {
    NotificationEventDraft,
    NotificationEventSnapshot,
    PreparedNotificationRecipient,
} from "../types";

/**
 * Lấy tên tài xế để snapshot notification không phụ thuộc vào quan hệ order sau này.
 */
async function loadDeliveryPersonNames(
    tx: Prisma.TransactionClient,
    event: NotificationEventDraft,
): Promise<{ oldName: string | null; newName: string | null }> {
    // 1. Gom ID hợp lệ và loại trùng trước khi query
    const personIds = Array.from(new Set([
        event.oldDeliveryPersonId,
        event.newDeliveryPersonId,
    ].filter((id): id is number => typeof id === "number")));

    if (personIds.length === 0) {
        return { oldName: null, newName: null };
    }

    // 2. Query tên và tạo map để đọc rõ old/new person
    const people = await tx.user.findMany({
        where: { id: { in: personIds } },
        select: { id: true, name: true },
    });
    const namesById = new Map(people.map((person) => [person.id, person.name]));

    return {
        oldName: event.oldDeliveryPersonId
            ? namesById.get(event.oldDeliveryPersonId) ?? null
            : null,
        newName: event.newDeliveryPersonId
            ? namesById.get(event.newDeliveryPersonId) ?? null
            : null,
    };
}

/**
 * Tạo snapshot đầy đủ để API và realtime dùng cùng một nguồn dữ liệu hiển thị.
 */
async function buildNotificationSnapshot(
    tx: Prisma.TransactionClient,
    event: NotificationEventDraft,
): Promise<NotificationEventSnapshot> {
    // 1. Lấy tên các tài xế có liên quan đến event
    const deliveryPersonNames = await loadDeliveryPersonNames(tx, event);

    // 2. Trả về snapshot chỉ chứa dữ liệu cần cho notification presentation
    return {
        orderId: event.orderId,
        orderCode: event.orderCode,
        actorName: event.actor.name,
        toStatus: event.toStatus,
        toPayment: event.toPayment,
        oldDeliveryPersonName: deliveryPersonNames.oldName,
        newDeliveryPersonName: deliveryPersonNames.newName,
    };
}

/**
 * Lưu một NotificationEvent, resolve recipient theo settings và tạo UserNotification.
 * Toàn bộ function dùng TransactionClient để caller quyết định ranh giới transaction.
 */
async function prepareSingleNotificationEvent(
    tx: Prisma.TransactionClient,
    eventDraft: NotificationEventDraft,
): Promise<PreparedNotificationRecipient[]> {
    // 1. Đọc policy duy nhất của event cùng danh sách permission OR được phép nhận.
    const rule = await tx.notificationRule.findUnique({
        where: { eventCode: eventDraft.eventCode },
        include: {
            permissionRequirements: {
                select: {
                    permission: {
                        select: { code: true },
                    },
                },
            },
        },
    });

    // 2. Resolve người nhận từ policy đang bật, permission role và preference cá nhân.
    const recipientIds = rule?.enabled
        ? await resolveNotificationRecipientIds(tx, eventDraft, rule)
        : [];

    // 3. Tạo snapshot trước khi order hoặc user relation có thể thay đổi
    const snapshot = await buildNotificationSnapshot(tx, eventDraft);

    // 4. Lưu domain event ngay cả khi chưa có recipient để giữ audit của pipeline
    const notificationEvent = await tx.notificationEvent.create({
        data: {
            eventCode: eventDraft.eventCode,
            typeNotification: eventDraft.typeNotification,
            orderId: eventDraft.orderId,
            logId: eventDraft.logId,
            actorId: eventDraft.actor.id,
            snapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
        select: {
            id: true,
            createdAt: true,
        },
    });

    // 5. Dừng khi không có user thỏa rule
    if (recipientIds.length === 0) {
        return [];
    }

    // 6. Lưu inbox delivery theo eventId; logId cũ để null nhằm hỗ trợ nhiều event trên một log
    const userNotifications = await tx.userNotification.createManyAndReturn({
        data: recipientIds.map((userId) => ({
            userId,
            eventId: notificationEvent.id,
            logId: null,
            snapshotType: eventDraft.typeNotification,
            snapshotOrderCode: eventDraft.orderCode,
            snapshotActorName: eventDraft.actor.name,
        })),
        skipDuplicates: true,
        select: {
            id: true,
            userId: true,
        },
    });

    // 7. Chuẩn bị payload đã persist để realtime không phải query và resolve lại
    return userNotifications.map((notification) => ({
        notificationId: notification.id,
        userId: notification.userId,
        eventId: notificationEvent.id,
        eventCode: eventDraft.eventCode,
        typeNotification: eventDraft.typeNotification,
        createdAt: notificationEvent.createdAt,
        snapshot,
    }));
}

/**
 * Lưu tuần tự tất cả event của một order mutation trong cùng transaction.
 * Thứ tự input cũng là thứ tự event được ghi nhận để dễ theo dõi khi debug.
 */
export async function prepareOrderNotifications(
    tx: Prisma.TransactionClient,
    eventDrafts: NotificationEventDraft[],
): Promise<PreparedNotificationRecipient[]> {
    const preparedRecipients: PreparedNotificationRecipient[] = [];

    // 1. Xử lý từng event và gom tất cả personal delivery đã persist
    for (const eventDraft of eventDrafts) {
        const eventRecipients = await prepareSingleNotificationEvent(tx, eventDraft);
        preparedRecipients.push(...eventRecipients);
    }

    return preparedRecipients;
}
