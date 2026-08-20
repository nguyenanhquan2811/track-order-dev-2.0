import { Prisma } from "@prisma/client";
import { resolveNotificationRecipientIds } from "../recipients/resolveRecipients";
import type {
    NotificationEventDraft,
    NotificationEventSnapshot,
    PreparedNotificationBatch,
    PreparedNotificationRecipient,
} from "../types";
import { buildWebPushPayload } from "../push/payload";

const EMPTY_NOTIFICATION_BATCH: PreparedNotificationBatch = {
    recipients: [],
    pushDeliveryIds: [],
};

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
): Promise<PreparedNotificationBatch> {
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
        return EMPTY_NOTIFICATION_BATCH;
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
    const recipients = userNotifications.map((notification) => ({
        notificationId: notification.id,
        userId: notification.userId,
        eventId: notificationEvent.id,
        eventCode: eventDraft.eventCode,
        typeNotification: eventDraft.typeNotification,
        createdAt: notificationEvent.createdAt,
        snapshot,
    }));

    // 8. Chỉ tạo outbox cho subscription đang active tại thời điểm transaction.
    // Worker vẫn preflight lại active/expiration/user trước network call ở Phase 3.
    const subscriptions = await tx.pushSubscription.findMany({
        where: {
            userId: { in: userNotifications.map((notification) => notification.userId) },
            active: true,
            OR: [
                { expirationTime: null },
                { expirationTime: { gt: new Date() } },
            ],
        },
        select: { id: true, userId: true },
    });
    const subscriptionsByUserId = new Map<number, { id: number }[]>();
    for (const subscription of subscriptions) {
        const current = subscriptionsByUserId.get(subscription.userId) ?? [];
        current.push({ id: subscription.id });
        subscriptionsByUserId.set(subscription.userId, current);
    }

    const deliveryRows = recipients.flatMap((recipient) => {
        const payload = buildWebPushPayload(recipient);
        return (subscriptionsByUserId.get(recipient.userId) ?? []).map((subscription) => ({
            notificationId: recipient.notificationId,
            subscriptionId: subscription.id,
            payload: payload as unknown as Prisma.InputJsonValue,
            tag: payload.tag,
        }));
    });

    if (deliveryRows.length === 0) {
        return { recipients, pushDeliveryIds: [] };
    }

    const pushDeliveries = await tx.pushDelivery.createManyAndReturn({
        data: deliveryRows,
        skipDuplicates: true,
        select: { id: true },
    });

    return {
        recipients,
        pushDeliveryIds: pushDeliveries.map((delivery) => delivery.id),
    };
}

/**
 * Lưu tuần tự tất cả event của một order mutation trong cùng transaction.
 * Thứ tự input cũng là thứ tự event được ghi nhận để dễ theo dõi khi debug.
 */
export async function prepareOrderNotifications(
    tx: Prisma.TransactionClient,
    eventDrafts: NotificationEventDraft[],
): Promise<PreparedNotificationBatch> {
    const preparedRecipients: PreparedNotificationRecipient[] = [];
    const pushDeliveryIds: number[] = [];

    // 1. Xử lý từng event và gom tất cả personal delivery đã persist
    for (const eventDraft of eventDrafts) {
        const eventBatch = await prepareSingleNotificationEvent(tx, eventDraft);
        preparedRecipients.push(...eventBatch.recipients);
        pushDeliveryIds.push(...eventBatch.pushDeliveryIds);
    }

    return {
        recipients: preparedRecipients,
        pushDeliveryIds: Array.from(new Set(pushDeliveryIds)),
    };
}
