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
                    role: {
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
    it("requires the event permission and either entire visibility or an order relationship", async () => {
        const { tx } = createTransaction([{ id: 1 }, { id: 2 }, { id: 3 }]);

        await resolveNotificationRecipients(tx, event, rule);

        expect(tx.user.findMany).toHaveBeenCalledWith({
            where: {
                isActive: true,
                AND: [
                    {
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
                    {
                        OR: [
                            {
                                role: {
                                    rolePermissions: {
                                        some: {
                                            permission: { code: { in: [PERMISSIONS.ORDER.VIEW_ENTIRE, PERMISSIONS.ORDER.UPDATE_INFOR] } },
                                        },
                                    },
                                },
                            },
                            { id: { in: [2, 3] } },
                        ],
                    },
                ],
            },
            select: {
                id: true,
                role: {
                    select: {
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

        await resolveNotificationRecipients(
            tx,
            { ...event, currentDeliveryPersonId: event.orderCreatorId },
            rule,
        );

        expect(tx.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({
                AND: expect.arrayContaining([
                    expect.objectContaining({
                        OR: expect.arrayContaining([{ id: { in: [2] } }]),
                    }),
                ]),
            }),
        }));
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
            permissions: [PERMISSIONS.ORDER.CREATE, PERMISSIONS.ORDER.UPDATE_DELIVERY],
        }]);

        await expect(resolveNotificationRecipients(tx, event, rule)).resolves.toEqual([{
            userId: 2,
            viewerPermissions: [PERMISSIONS.ORDER.CREATE, PERMISSIONS.ORDER.UPDATE_DELIVERY],
        }]);
    });
});
