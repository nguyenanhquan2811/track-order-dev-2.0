import { OrderStatus, PaymentStatus, Prisma, TypeNotification } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
import { deriveCutOrderCreatedEvent } from "../events/productionEvents";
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

function createTransaction(users: { id: number; permissions?: string[]; slug?: string; active?: boolean }[], mutedUserIds: number[] = []) {
    return {
        tx: {
            user: {
                findMany: vi.fn().mockResolvedValue(users.map((user) => ({
                    id: user.id,
                    isActive: user.active ?? true,
                    role: {
                        slug: user.slug ?? "test-role",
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
    it("NO_STOCK delivers only to active Sales creator with own order detail, even with obsolete UPDATE_INFOR rule", async () => {
        const oldRule = { ...rule, permissionRequirements: [{ permission: { code: PERMISSIONS.ORDER.UPDATE_INFOR } }] };
        const sales = { id: 2, slug: "sales", permissions: [PERMISSIONS.ORDER.VIEW_DETAIL] };
        const draft = { ...event, eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK, toStatus: OrderStatus.NO_STOCK };
        const { tx } = createTransaction([sales, { ...sales, id: 5 }, {
            id: 3, slug: "coordinator", permissions: [PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.VIEW_DETAIL],
        }]);
        await expect(resolveNotificationRecipients(tx, draft, oldRule)).resolves.toEqual([{ userId: 2, viewerPermissions: sales.permissions }]);
        expect(tx.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 2, isActive: true, role: { slug: "sales" } } }));
        for (const candidate of [
            { ...sales, active: false }, { ...sales, permissions: [PERMISSIONS.ORDER.UPDATE_INFOR] }, { ...sales, slug: "coordinator" },
        ]) {
            await expect(resolveNotificationRecipients(createTransaction([candidate]).tx, draft, oldRule)).resolves.toEqual([]);
        }
        await expect(resolveNotificationRecipients(createTransaction([sales], [sales.id]).tx, draft, oldRule)).resolves.toEqual([]);
        await expect(resolveNotificationRecipients(createTransaction([sales]).tx, draft, null)).resolves.toEqual([]);
    });

    it("cut event routes strictly by nextTrack (PULLING -> procurement, CUTTING -> coordinator)", async () => {
        const P = PERMISSIONS.PRODUCTION;
        const enabledProcurement = { id: 10, slug: "procurement", permissions: [P.VIEW, P.START_PULLING] };
        const enabledCoordinator = { id: 20, slug: "coordinator", permissions: [P.VIEW, P.START_CUTTING, PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.ORDER.VIEW_ENTIRE] };
        const { tx } = createTransaction([
            enabledProcurement, { ...enabledProcurement, id: 11, active: false }, { ...enabledProcurement, id: 12 },
            { ...enabledProcurement, id: 13, slug: "admin" }, { ...enabledProcurement, id: 14, permissions: [P.START_PULLING] },
            { ...enabledProcurement, id: 15, permissions: [P.VIEW, PERMISSIONS.ORDER.VIEW_ENTIRE] },
            enabledCoordinator,
        ], [12]);
        const pullingCase = { id: `c${"2".repeat(24)}`, orderId: 10, cycle: 1, stage: "CUT_ORDER_CREATED", nextTrack: "PULLING", closedAt: null } as const;
        const pullingRecord = { orderId: 10, orderStatus: "CUT_ORDER_CREATED", createdById: 2, deliveryPersonId: null, activeCase: pullingCase } as const;
        const create = (rec: Parameters<typeof deriveCutOrderCreatedEvent>[0]) => deriveCutOrderCreatedEvent(rec, "BH0010", event.actor);
        await expect(resolveNotificationRecipients(tx, create(pullingRecord), rule)).resolves.toEqual([{ userId: 10, viewerPermissions: enabledProcurement.permissions }]);
        expect(tx.userNotificationPreference.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED, enabled: false, userId: { in: [10, 12] },
        } }));

        const cuttingRecord = { ...pullingRecord, activeCase: { ...pullingCase, nextTrack: "CUTTING" as const } };
        const coordTx = createTransaction([enabledProcurement, enabledCoordinator]).tx;
        await expect(resolveNotificationRecipients(coordTx, create(cuttingRecord), rule)).resolves.toEqual([{ userId: 20, viewerPermissions: enabledCoordinator.permissions }]);

        await expect(resolveNotificationRecipients(tx, create({ ...pullingRecord, activeCase: { ...pullingCase, stage: "PULLING" } }), rule)).resolves.toEqual([]);
        await expect(resolveNotificationRecipients(tx, create({ ...pullingRecord, activeCase: { ...pullingCase, orderId: 999 } }), rule)).resolves.toEqual([]);
        await expect(resolveNotificationRecipients(tx, { ...create(pullingRecord), productionRecord: undefined }, rule)).resolves.toEqual([]);
    });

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

    it("người có quyền order:update:infor (điều phối / custom role) luôn nhận thông báo complaint.processing khi kho tạo đơn khiếu nại", async () => {
        const processingRule = {
            excludeActor: true,
            permissionRequirements: [
                { permission: { code: PERMISSIONS.ORDER.UPDATE_INFOR } },
                { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
                { permission: { code: PERMISSIONS.COMPLAINT.VIEW } },
            ],
        };
        const { tx } = createTransaction([
            {
                id: 3,
                slug: "coordinator",
                permissions: [PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.VIEW, PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.COMPLAINT.VIEW],
            },
            {
                id: 30,
                slug: "custom_dispatch",
                permissions: [PERMISSIONS.ORDER.UPDATE_INFOR],
            },
            {
                id: 2,
                slug: "sales",
                permissions: [PERMISSIONS.ORDER.CREATE, PERMISSIONS.ORDER.VIEW, PERMISSIONS.COMPLAINT.VIEW],
            },
            {
                id: 22,
                slug: "sales",
                permissions: [PERMISSIONS.ORDER.CREATE, PERMISSIONS.ORDER.VIEW, PERMISSIONS.COMPLAINT.VIEW],
            },
            {
                id: 8,
                slug: "warehouse",
                permissions: [PERMISSIONS.ORDER.VIEW, PERMISSIONS.COMPLAINT.VIEW, PERMISSIONS.COMPLAINT.REVIEW],
            },
        ]);

        const recipients = await resolveNotificationRecipients(tx, {
            ...event,
            actor: { id: 8, name: "Kho" },
            eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_PROCESSING,
            typeNotification: TypeNotification.COMPLAINT_ACTIVITY,
            orderId: 205,
            orderCode: "BH00002-KN1",
            orderCreatorId: 2,
            currentDeliveryPersonId: null,
            oldDeliveryPersonId: null,
            newDeliveryPersonId: null,
            toStatus: OrderStatus.PREPARED,
            toPayment: null,
        }, processingRule);

        expect(recipients.map((r) => r.userId)).toEqual([3, 30, 2]);
    });
});
