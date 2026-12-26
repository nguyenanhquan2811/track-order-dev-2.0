import { Prisma } from "@prisma/client";
import { resolveNotificationRecipients } from "../recipients/resolveRecipients";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
import type { OrderNotificationDraft } from "../events/productionEvents";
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

type NotificationRuleWithPermissions = {
    eventCode: string;
    enabled: boolean;
    excludeActor: boolean;
    permissionRequirements: {
        permission: { code: string };
    }[];
};

type CachedOrderSnapshot = {
    orderCode: string;
    customerName: string | null;
    deliveryAddress: string | null;
    deliveryPerson: { name: string } | null;
} | null;

interface PrepareBatchCache {
    orders: Map<number, CachedOrderSnapshot>;
    personNames: Map<number, string | null>;
}

/**
 * Lấy tên tài xế để snapshot notification không phụ thuộc vào quan hệ order sau này.
 */
async function loadDeliveryPersonNames(
    tx: Prisma.TransactionClient,
    event: NotificationEventDraft,
    cache: PrepareBatchCache,
): Promise<{ oldName: string | null; newName: string | null }> {
    // 1. Gom ID hợp lệ chưa có trong cache (và tận dụng actor.name khi khớp actor).
    const personIds = Array.from(new Set([
        event.oldDeliveryPersonId,
        event.newDeliveryPersonId,
    ].filter((id): id is number => typeof id === "number")));

    if (personIds.length === 0) {
        return { oldName: null, newName: null };
    }

    for (const id of personIds) {
        if (!cache.personNames.has(id) && event.actor.id === id && event.actor.name) {
            cache.personNames.set(id, event.actor.name);
        }
    }

    const missingIds = personIds.filter((id) => !cache.personNames.has(id));
    if (missingIds.length > 0) {
        const people = await tx.user.findMany({
            where: { id: { in: missingIds } },
            select: { id: true, name: true },
        });
        const fetched = new Map(people.map((person) => [person.id, person.name]));
        for (const id of missingIds) {
            cache.personNames.set(id, fetched.get(id) ?? null);
        }
    }

    return {
        oldName: event.oldDeliveryPersonId
            ? cache.personNames.get(event.oldDeliveryPersonId) ?? null
            : null,
        newName: event.newDeliveryPersonId
            ? cache.personNames.get(event.newDeliveryPersonId) ?? null
            : null,
    };
}

/**
 * Tạo snapshot đầy đủ để API và realtime dùng cùng một nguồn dữ liệu hiển thị.
 */
async function buildNotificationSnapshot(
    tx: Prisma.TransactionClient,
    event: NotificationEventDraft,
    cache: PrepareBatchCache,
): Promise<NotificationEventSnapshot> {
    if (event.eventCode === NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK) {
        return {
            orderId: event.orderId,
            orderCode: event.orderCode,
            actorName: "Hệ thống",
            toStatus: event.toStatus,
            toPayment: null,
            oldDeliveryPersonName: null,
            newDeliveryPersonName: null,
        };
    }

    const resolveOrder = async (): Promise<CachedOrderSnapshot> => {
        if (event.orderSnapshot) {
            return {
                orderCode: event.orderSnapshot.orderCode,
                customerName: event.orderSnapshot.customerName,
                deliveryAddress: event.orderSnapshot.deliveryAddress,
                deliveryPerson: event.orderSnapshot.deliveryPersonName
                    ? { name: event.orderSnapshot.deliveryPersonName }
                    : null,
            };
        }
        if (cache.orders.has(event.orderId)) {
            return cache.orders.get(event.orderId) ?? null;
        }
        const fetched = await tx.order.findUnique({
            where: { id: event.orderId },
            select: {
                orderCode: true,
                customerName: true,
                deliveryAddress: true,
                deliveryPerson: { select: { name: true } },
            },
        });
        cache.orders.set(event.orderId, fetched);
        return fetched;
    };

    // 1. Chụp dữ liệu nghiệp vụ ngay trong transaction để notification xóa đơn vẫn tự đủ.
    const [deliveryPersonNames, order, log] = await Promise.all([
        loadDeliveryPersonNames(tx, event, cache),
        resolveOrder(),
        event.logId
            ? tx.orderStatusLog.findUnique({
                where: { id: event.logId },
                select: {
                    fromStatus: true,
                    fromPayment: true,
                    note: true,
                    oldDeliveryAddress: true,
                    newDeliveryAddress: true,
                    oldVehicleInfo: true,
                    newVehicleInfo: true,
                    oldDispatchNote: true,
                    newDispatchNote: true,
                },
            })
            : Promise.resolve(null),
    ]);

    // 2. Raw snapshot chỉ nằm phía server; client chỉ nhận presentation đã lọc theo viewerPermissions.
    return {
        orderId: event.orderId,
        orderCode: order?.orderCode ?? event.orderCode,
        actorName: event.actor.name,
        customerName: order?.customerName ?? null,
        deliveryAddress: order?.deliveryAddress ?? null,
        currentDeliveryPersonName: order?.deliveryPerson?.name ?? deliveryPersonNames.newName,
        actorType: event.actor.type ?? "USER",
        fromStatus: log?.fromStatus ?? null,
        fromPayment: log?.fromPayment ?? null,
        changeNote: event.changeNote ?? log?.note ?? null,
        oldDeliveryAddress: log?.oldDeliveryAddress ?? null,
        newDeliveryAddress: log?.newDeliveryAddress ?? null,
        oldVehicleInfo: log?.oldVehicleInfo ?? null,
        newVehicleInfo: log?.newVehicleInfo ?? null,
        oldDispatchNote: log?.oldDispatchNote ?? null,
        newDispatchNote: log?.newDispatchNote ?? null,
        toStatus: event.toStatus,
        toPayment: event.toPayment,
        oldDeliveryPersonName: deliveryPersonNames.oldName,
        newDeliveryPersonName: deliveryPersonNames.newName,
        ...(event.complaintId != null ? { complaintId: event.complaintId } : {}),
        ...(event.complaintCode != null ? { complaintCode: event.complaintCode } : {}),
        ...(event.rootOrderId != null ? { rootOrderId: event.rootOrderId } : {}),
        ...(event.rootOrderCode != null ? { rootOrderCode: event.rootOrderCode } : {}),
        ...(event.complaintStatus != null ? { complaintStatus: event.complaintStatus } : {}),
        ...(event.complaintResolution != null ? { complaintResolution: event.complaintResolution } : {}),
        ...(event.cancellationReason != null ? { cancellationReason: event.cancellationReason } : {}),
    };
}

/**
 * Lưu một NotificationEvent, resolve recipient theo settings và tạo UserNotification.
 * Toàn bộ function dùng TransactionClient để caller quyết định ranh giới transaction.
 */
async function prepareSingleNotificationEvent(
    tx: Prisma.TransactionClient,
    eventDraft: OrderNotificationDraft,
    rule: NotificationRuleWithPermissions | null,
    cache: PrepareBatchCache,
): Promise<PreparedNotificationBatch> {
    // 1. Resolve người nhận từ policy đang bật, permission role và preference cá nhân.
    const resolvedRecipients = rule?.enabled
        ? await resolveNotificationRecipients(tx, eventDraft, rule)
        : [];

    // 2. Tạo snapshot trước khi order hoặc user relation có thể thay đổi
    const snapshot = await buildNotificationSnapshot(tx, eventDraft, cache);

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
    if (resolvedRecipients.length === 0) {
        return EMPTY_NOTIFICATION_BATCH;
    }

    const viewerPermissionsByUserId = new Map(
        resolvedRecipients.map(({ userId, viewerPermissions }) => [userId, viewerPermissions]),
    );

    // 6. Lưu inbox delivery theo eventId; logId cũ để null nhằm hỗ trợ nhiều event trên một log
    const userNotifications = await tx.userNotification.createManyAndReturn({
        data: resolvedRecipients.map(({ userId }) => ({
            userId,
            eventId: notificationEvent.id,
            logId: null,
            snapshotType: eventDraft.typeNotification,
            snapshotOrderCode: eventDraft.orderCode,
            snapshotActorName: snapshot.actorName,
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
        viewerPermissions: viewerPermissionsByUserId.get(notification.userId) ?? [],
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

    // tạo map user -> subscription
    const subscriptionsByUserId = new Map<number, { id: number }[]>();
    for (const subscription of subscriptions) {
        const current = subscriptionsByUserId.get(subscription.userId) ?? [];
        current.push({ id: subscription.id });
        subscriptionsByUserId.set(subscription.userId, current);
    }

    // 9. Tạo pushDeliveryRows để chuẩn bị gửi push
    const deliveryRows = recipients.flatMap((recipient) => {
        const payload = buildWebPushPayload(recipient);
        return (subscriptionsByUserId.get(recipient.userId) ?? []).map((subscription) => ({
            notificationId: recipient.notificationId,
            subscriptionId: subscription.id,
            payload: payload as unknown as Prisma.InputJsonValue,
            tag: payload.tag,
        }));
    });

    // nếu không có push delivery thì trả về
    if (deliveryRows.length === 0) {
        return { recipients, pushDeliveryIds: [] };
    }

    // 10. Tạo pushDeliveries từ deliveryRows và trả về pushDeliveryIds
    const pushDeliveries = await tx.pushDelivery.createManyAndReturn({
        data: deliveryRows,
        skipDuplicates: true,
        select: { id: true },
    });

    // trả về recipients và pushDeliveryIds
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
    eventDrafts: readonly OrderNotificationDraft[],
): Promise<PreparedNotificationBatch> {
    if (eventDrafts.length === 0) {
        return EMPTY_NOTIFICATION_BATCH;
    }

    // 1. Đọc toàn bộ notification rule trong 1 query duy nhất thay vì N findUnique.
    const uniqueEventCodes = Array.from(new Set(eventDrafts.map((draft) => draft.eventCode)));
    const rules = await tx.notificationRule.findMany({
        where: { eventCode: { in: uniqueEventCodes } },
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
    const rulesByEventCode = new Map<string, NotificationRuleWithPermissions>(
        rules.map((rule) => [rule.eventCode, rule]),
    );
    const cache: PrepareBatchCache = {
        orders: new Map(),
        personNames: new Map(),
    };

    const preparedRecipients: PreparedNotificationRecipient[] = [];
    const pushDeliveryIds: number[] = [];

    // 2. Xử lý từng event và gom tất cả personal delivery đã persist
    for (const eventDraft of eventDrafts) {
        const eventBatch = await prepareSingleNotificationEvent(
            tx,
            eventDraft,
            rulesByEventCode.get(eventDraft.eventCode) ?? null,
            cache,
        );
        preparedRecipients.push(...eventBatch.recipients);
        pushDeliveryIds.push(...eventBatch.pushDeliveryIds);
    }

    // return push delivery ids để xử lý ở webhook của webpush
    return {
        recipients: preparedRecipients,
        pushDeliveryIds: Array.from(new Set(pushDeliveryIds)),
    };
}
