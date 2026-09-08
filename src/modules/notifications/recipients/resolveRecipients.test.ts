import { OrderStatus, PaymentStatus, Prisma, TypeNotification } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
import type { NotificationEventDraft } from "../types";
import { resolveNotificationRecipients } from "./resolveRecipients";

const event: NotificationEventDraft = {
    eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
    typeNotification: TypeNotification.UPDATE_DELIVERY_INFO,
    orderId: 10,
    orderCode: "ORD-10",
    orderCreatorId: 2,
    currentDeliveryPersonId: 3,
    oldDeliveryPersonId: 3,
    newDeliveryPersonId: 3,
    actor: { id: 9, name: "Actor" },
    logId: 1,
    toStatus: OrderStatus.DELIVERING,
    toPayment: PaymentStatus.PAID,
};

const rule = {
    excludeActor: true,
    permissionRequirements: [
        { permission: { code: PERMISSIONS.ORDER.VIEW_DETAIL } },
        { permission: { code: PERMISSIONS.ORDER.UPDATE_INFOR } },
    ],
};

function createTransaction(users: { id: number; permissions?: string[] }[], mutedUserIds: number[] = []) {
    return {
        tx: {
            user: {
                findMany: vi.fn().mockResolvedValue(users.map((user) => ({
                    id: user.id,
                    isActive: true,
                    role: {
                        slug: "test-role",
                        rolePermissions: (user.permissions ?? [PERMISSIONS.ORDER.VIEW_DETAIL])
                            .map((code) => ({ permission: { code } })),
                    },
                }))),
            },
            userNotificationPreference: {
                findMany: vi.fn().mockResolvedValue(mutedUserIds.map((userId) => ({ userId }))),
            },
        } as unknown as Prisma.TransactionClient,
    };
}

describe("resolveNotificationRecipients", () => {
    it("lọc candidate theo permission của rule rồi áp detail scope chuẩn", async () => {
        const { tx } = createTransaction([{ id: 1 }, { id: 2 }, { id: 3 }]);

        await expect(resolveNotificationRecipients(tx, event, rule)).resolves.toEqual([
            { userId: 2, viewerPermissions: [PERMISSIONS.ORDER.VIEW_DETAIL] },
            { userId: 3, viewerPermissions: [PERMISSIONS.ORDER.VIEW_DETAIL] },
        ]);

        expect(tx.user.findMany).toHaveBeenCalledWith({
            where: {
                isActive: true,
                role: {
                    rolePermissions: {
                        some: {
                            permission: {
                                code: {
                                    in: [
                                        PERMISSIONS.ORDER.VIEW_DETAIL,
                                        PERMISSIONS.ORDER.UPDATE_INFOR,
                                    ],
                                },
                            },
                        },
                    },
                },
            },
            select: {
                id: true,
                isActive: true,
                role: {
                    select: {
                        slug: true,
                        rolePermissions: {
                            select: {
                                permission: { select: { code: true } },
                            },
                        },
                    },
                },
            },
        });
    });

    it("deduplicates a user who both created and delivers the order", async () => {
        const { tx } = createTransaction([{ id: 2 }]);

        await expect(resolveNotificationRecipients(
            tx,
            { ...event, currentDeliveryPersonId: event.orderCreatorId },
            rule,
        )).resolves.toEqual([{
            userId: 2,
            viewerPermissions: [PERMISSIONS.ORDER.VIEW_DETAIL],
        }]);
    });

    it("still removes muted recipients and the actor after visibility filtering", async () => {
        const { tx } = createTransaction([{ id: 2 }, { id: 3 }, { id: 9 }], [3]);

        await expect(resolveNotificationRecipients(tx, event, rule)).resolves.toEqual([{
            userId: 2,
            viewerPermissions: [PERMISSIONS.ORDER.VIEW_DETAIL],
        }]);
    });

    it("trả về toàn bộ quyền của từng recipient để formatter chọn đúng nghiệp vụ", async () => {
        const { tx } = createTransaction([{
            id: 2,
            permissions: [
                PERMISSIONS.ORDER.CREATE,
                PERMISSIONS.ORDER.UPDATE_DELIVERY,
                PERMISSIONS.ORDER.VIEW_DETAIL,
            ],
        }]);

        await expect(resolveNotificationRecipients(tx, event, rule)).resolves.toEqual([{
            userId: 2,
            viewerPermissions: [
                PERMISSIONS.ORDER.CREATE,
                PERMISSIONS.ORDER.UPDATE_DELIVERY,
                PERMISSIONS.ORDER.VIEW_DETAIL,
            ],
        }]);
    });

    it("delivery nhận order.created của đơn chưa phân công qua UNASSIGNED list scope", async () => {
        const deliveryRule = {
            excludeActor: true,
            permissionRequirements: [
                { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
            ],
        };
        const { tx } = createTransaction([{
            id: 20,
            permissions: [
                PERMISSIONS.ORDER.VIEW,
                PERMISSIONS.ORDER.VIEW_DETAIL,
                PERMISSIONS.ORDER.UPDATE_DELIVERY,
            ],
        }]);

        await expect(resolveNotificationRecipients(tx, {
            ...event,
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            typeNotification: TypeNotification.CREATE_ORDER,
            currentDeliveryPersonId: null,
        }, deliveryRule)).resolves.toEqual([{
            userId: 20,
            viewerPermissions: [
                PERMISSIONS.ORDER.VIEW,
                PERMISSIONS.ORDER.VIEW_DETAIL,
                PERMISSIONS.ORDER.UPDATE_DELIVERY,
            ],
        }]);
    });

    it("delivery nhận CANCELLED → CREATED của đơn chưa phân công qua UNASSIGNED list scope", async () => {
        const reopenedRule = {
            excludeActor: true,
            permissionRequirements: [
                { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
            ],
        };
        const { tx } = createTransaction([{
            id: 20,
            permissions: [
                PERMISSIONS.ORDER.VIEW,
                PERMISSIONS.ORDER.VIEW_DETAIL,
                PERMISSIONS.ORDER.UPDATE_DELIVERY,
            ],
        }]);

        await expect(resolveNotificationRecipients(tx, {
            ...event,
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
            typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
            currentDeliveryPersonId: null,
            toStatus: OrderStatus.CREATED,
        }, reopenedRule)).resolves.toEqual([{
            userId: 20,
            viewerPermissions: [
                PERMISSIONS.ORDER.VIEW,
                PERMISSIONS.ORDER.VIEW_DETAIL,
                PERMISSIONS.ORDER.UPDATE_DELIVERY,
            ],
        }]);
    });

    it("không mở rộng order.created chưa phân công cho user chỉ có list view", async () => {
        const viewRule = {
            excludeActor: true,
            permissionRequirements: [
                { permission: { code: PERMISSIONS.ORDER.VIEW } },
            ],
        };
        const { tx } = createTransaction([{
            id: 21,
            permissions: [PERMISSIONS.ORDER.VIEW, PERMISSIONS.ORDER.VIEW_DETAIL],
        }]);

        await expect(resolveNotificationRecipients(tx, {
            ...event,
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            typeNotification: TypeNotification.CREATE_ORDER,
            currentDeliveryPersonId: null,
        }, viewRule)).resolves.toEqual([]);
    });

    it("người giao cũ vẫn nhận event unassigned sau khi mất current detail scope", async () => {
        const { tx } = createTransaction([{ id: 3 }]);

        await expect(resolveNotificationRecipients(tx, {
            ...event,
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
            typeNotification: TypeNotification.UPDATE_DELIVERY_PERSON,
            currentDeliveryPersonId: null,
            oldDeliveryPersonId: 3,
            newDeliveryPersonId: null,
        }, rule)).resolves.toEqual([{
            userId: 3,
            viewerPermissions: [PERMISSIONS.ORDER.VIEW_DETAIL],
        }]);
    });
});
