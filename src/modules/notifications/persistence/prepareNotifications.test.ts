import { OrderStatus, PaymentStatus, Prisma, TypeNotification } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
import { deriveCutOrderCreatedEvent } from "../events/productionEvents";
import { webPushPayloadV1Schema } from "../push/payload";
import type { NotificationEventDraft } from "../types";
import { prepareOrderNotifications } from "./prepareNotifications";

const event: NotificationEventDraft = {
    eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
    typeNotification: TypeNotification.UPDATE_DELIVERY_INFO,
    orderId: 10,
    orderCode: "BH00010",
    orderCreatorId: 2,
    currentDeliveryPersonId: null,
    oldDeliveryPersonId: null,
    newDeliveryPersonId: null,
    actor: { id: 9, name: "Điều phối" },
    logId: 50,
    toStatus: OrderStatus.PREPARED,
    toPayment: PaymentStatus.NOT_CONFIRMED,
};

function createTransaction(subscriptions: { id: number; userId: number }[]) {
    return {
        notificationRule: {
            findMany: vi.fn().mockResolvedValue([{
                eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
                enabled: true,
                excludeActor: true,
                permissionRequirements: [{ permission: { code: PERMISSIONS.ORDER.VIEW_DETAIL } }],
            }]),
        },
        user: {
            findMany: vi.fn().mockResolvedValue([{
                id: 2,
                isActive: true,
                role: {
                    slug: "test-role",
                    rolePermissions: [
                        { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
                        { permission: { code: PERMISSIONS.ORDER.VIEW_DETAIL } },
                    ],
                },
            }]),
        },
        order: {
            findUnique: vi.fn().mockResolvedValue({
                orderCode: "BH00010",
                customerName: "Khách hàng A",
                deliveryAddress: "123 Đường A",
                deliveryPerson: null,
            }),
        },
        orderStatusLog: {
            findUnique: vi.fn().mockResolvedValue({
                fromStatus: OrderStatus.PREPARED,
                fromPayment: PaymentStatus.NOT_CONFIRMED,
                note: "Điều phối cập nhật địa chỉ giao hàng",
                oldDeliveryAddress: null,
                newDeliveryAddress: "123 Đường A",
                oldVehicleInfo: null,
                newVehicleInfo: null,
                oldDispatchNote: null,
                newDispatchNote: null,
            }),
        },
        userNotificationPreference: {
            findMany: vi.fn().mockResolvedValue([]),
        },
        notificationEvent: {
            create: vi.fn().mockResolvedValue({
                id: 90,
                createdAt: new Date("2026-08-20T00:00:00.000Z"),
            }),
        },
        userNotification: {
            createManyAndReturn: vi.fn().mockResolvedValue([{ id: 100, userId: 2 }]),
        },
        pushSubscription: {
            findMany: vi.fn().mockResolvedValue(subscriptions),
        },
        pushDelivery: {
            createManyAndReturn: vi.fn().mockResolvedValue(
                subscriptions.map((_, index) => ({ id: 500 + index })),
            ),
        },
    };
}

describe("prepareOrderNotifications push outbox", () => {
    it("persist one cut event with full snapshot, inbox row and push opening /orders/[id]", async () => {
        const tx = createTransaction([{ id: 301, userId: 32 }, { id: 302, userId: 32 }]);
        tx.notificationRule.findMany.mockResolvedValue([{
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED,
            enabled: true,
            excludeActor: true,
            permissionRequirements: [{ permission: { code: PERMISSIONS.PRODUCTION.START_PULLING } }],
        }]);
        const P = PERMISSIONS.PRODUCTION;
        const broad = [PERMISSIONS.ORDER.CREATE, PERMISSIONS.ORDER.VIEW_ENTIRE, PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.ORDER.UPDATE_INFOR];
        const candidate = (id: number, slug: string, codes: string[]) => ({
            isActive: true, id, role: { slug, rolePermissions: codes.map((code) => ({ permission: { code } })) },
        });
        tx.user.findMany.mockResolvedValue([
            candidate(2, "sales", [...broad, P.VIEW, P.START_PULLING]),
            candidate(31, "procurement", [...broad, P.VIEW]),
            candidate(32, "procurement", [...broad, P.VIEW, P.START_PULLING]),
        ]);
        tx.userNotification.createManyAndReturn.mockResolvedValue([{ id: 100, userId: 32 }]);
        const draft = deriveCutOrderCreatedEvent({
            orderId: 10, createdById: 2, deliveryPersonId: null, orderStatus: "CUT_ORDER_CREATED",
            activeCase: { id: `c${"1".repeat(24)}`, orderId: 10, cycle: 1, stage: "CUT_ORDER_CREATED", nextTrack: "PULLING", closedAt: null },
        }, "BH00010", { id: 2, name: "fixture-actor" });
        const result = await prepareOrderNotifications(tx as unknown as Prisma.TransactionClient, [draft]);
        expect(result.recipients.map(({ userId }) => userId)).toEqual([32]);
        expect(result.pushDeliveryIds).toEqual([500, 501]);
        expect(tx.order.findUnique).toHaveBeenCalledTimes(1);
        expect(tx.notificationEvent.create).toHaveBeenCalledTimes(1);
        expect(tx.notificationEvent.create.mock.calls[0]?.[0].data).toMatchObject({
            eventCode: "order.production.cut_order_created", logId: null,
            snapshot: { orderId: 10, orderCode: "BH00010", actorName: "fixture-actor" },
        });
        const inbox = tx.userNotification.createManyAndReturn.mock.calls[0]?.[0];
        expect(inbox).toMatchObject({ skipDuplicates: true, data: [{ userId: 32, eventId: 90 }] });
        expect(inbox.data).toHaveLength(1);
        const deliveries = tx.pushDelivery.createManyAndReturn.mock.calls[0]?.[0];
        expect(deliveries.skipDuplicates).toBe(true);
        expect(deliveries.data.map((row: { notificationId: number; subscriptionId: number }) => [row.notificationId, row.subscriptionId]))
            .toEqual([[100, 301], [100, 302]]);
        const payload = webPushPayloadV1Schema.parse(deliveries.data[0].payload);
        expect(payload).toMatchObject({ title: "BH00010: Khách hàng A", url: "/orders/10", body: expect.stringContaining("Lệnh cắt") });
    });

    it("honors a disabled hard-audience rule without suppressing the stored event", async () => {
        const tx = createTransaction([]);
        tx.notificationRule.findMany.mockResolvedValue([{
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK,
            enabled: false,
            excludeActor: true,
            permissionRequirements: [],
        }]);
        const result = await prepareOrderNotifications(tx as unknown as Prisma.TransactionClient, [{
            ...event, eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK, toStatus: "NO_STOCK",
        }]);
        expect(result).toEqual({ recipients: [], pushDeliveryIds: [] });
        expect(tx.notificationEvent.create).toHaveBeenCalledTimes(1);
        expect(tx.user.findMany).not.toHaveBeenCalled();
        expect(tx.userNotification.createManyAndReturn).not.toHaveBeenCalled();
    });

    it("persist inbox cho delivery khi order.created chưa có người giao", async () => {
        const tx = createTransaction([]);
        tx.notificationRule.findMany.mockResolvedValue([{
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            enabled: true,
            excludeActor: true,
            permissionRequirements: [
                { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
            ],
        }]);
        tx.user.findMany.mockResolvedValue([{
            id: 20,
            isActive: true,
            role: {
                slug: "delivery",
                rolePermissions: [
                    { permission: { code: PERMISSIONS.ORDER.VIEW } },
                    { permission: { code: PERMISSIONS.ORDER.VIEW_DETAIL } },
                    { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
                ],
            },
        }]);
        tx.userNotification.createManyAndReturn.mockResolvedValue([{ id: 100, userId: 20 }]);

        const result = await prepareOrderNotifications(
            tx as unknown as Prisma.TransactionClient,
            [{
                ...event,
                eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
                typeNotification: TypeNotification.CREATE_ORDER,
                currentDeliveryPersonId: null,
            }],
        );

        expect(result.recipients).toEqual([
            expect.objectContaining({ userId: 20, eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED }),
        ]);
        expect(tx.userNotification.createManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({
            data: [expect.objectContaining({ userId: 20 })],
        }));
    });

    it("persist inbox cho delivery khi đơn chưa gán được mở lại từ CANCELLED", async () => {
        const tx = createTransaction([]);
        tx.notificationRule.findMany.mockResolvedValue([{
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
            enabled: true,
            excludeActor: true,
            permissionRequirements: [
                { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
            ],
        }]);
        tx.user.findMany.mockResolvedValue([{
            id: 20,
            isActive: true,
            role: {
                slug: "delivery",
                rolePermissions: [
                    { permission: { code: PERMISSIONS.ORDER.VIEW } },
                    { permission: { code: PERMISSIONS.ORDER.VIEW_DETAIL } },
                    { permission: { code: PERMISSIONS.ORDER.UPDATE_DELIVERY } },
                ],
            },
        }]);
        tx.userNotification.createManyAndReturn.mockResolvedValue([{ id: 101, userId: 20 }]);

        const result = await prepareOrderNotifications(
            tx as unknown as Prisma.TransactionClient,
            [{
                ...event,
                eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
                typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
                currentDeliveryPersonId: null,
                toStatus: OrderStatus.CREATED,
            }],
        );

        expect(result.recipients).toEqual([
            expect.objectContaining({
                userId: 20,
                eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
            }),
        ]);
    });

    it("tạo một delivery cho mỗi thiết bị active trong cùng transaction", async () => {
        const tx = createTransaction([{ id: 201, userId: 2 }, { id: 202, userId: 2 }]);

        const result = await prepareOrderNotifications(
            tx as unknown as Prisma.TransactionClient,
            [event],
        );

        expect(result.recipients).toHaveLength(1);
        expect(result.recipients[0]?.viewerPermissions).toContain(PERMISSIONS.ORDER.UPDATE_DELIVERY);
        expect(result.pushDeliveryIds).toEqual([500, 501]);
        expect(tx.pushDelivery.createManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({
            skipDuplicates: true,
            data: expect.arrayContaining([
                expect.objectContaining({ notificationId: 100, subscriptionId: 201, tag: "order-10" }),
                expect.objectContaining({ notificationId: 100, subscriptionId: 202, tag: "order-10" }),
            ]),
        }));
        expect(tx.pushDelivery.createManyAndReturn).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.arrayContaining([
                expect.objectContaining({
                    payload: expect.objectContaining({
                        title: "BH00010",
                        body: expect.stringContaining("123 Đường A"),
                    }),
                }),
            ]),
        }));
        const firstPayload = tx.pushDelivery.createManyAndReturn.mock.calls[0]?.[0]?.data[0]?.payload;
        expect(firstPayload.body).toContain("123 Đường A\nCập nhật bởi Điều phối.");
    });

    it("vẫn tạo inbox/realtime aggregate khi user chưa đăng ký push", async () => {
        const tx = createTransaction([]);

        const result = await prepareOrderNotifications(
            tx as unknown as Prisma.TransactionClient,
            [event],
        );

        expect(result.recipients).toHaveLength(1);
        expect(result.pushDeliveryIds).toEqual([]);
        expect(tx.pushDelivery.createManyAndReturn).not.toHaveBeenCalled();
    });

    it("gom và loại trùng delivery ID của nhiều event trước publication boundary", async () => {
        const tx = createTransaction([{ id: 201, userId: 2 }]);

        const result = await prepareOrderNotifications(
            tx as unknown as Prisma.TransactionClient,
            [event, event],
        );

        expect(result.recipients).toHaveLength(2);
        expect(result.pushDeliveryIds).toEqual([500]);
        expect(tx.notificationRule.findMany).toHaveBeenCalledTimes(1);
        expect(tx.order.findUnique).toHaveBeenCalledTimes(1);
        expect(tx.pushDelivery.createManyAndReturn).toHaveBeenCalledTimes(2);
    });

    it("tái dùng orderSnapshot và bỏ qua tx.order.findUnique khi caller truyền sẵn", async () => {
        const tx = createTransaction([]);
        const result = await prepareOrderNotifications(tx as unknown as Prisma.TransactionClient, [{
            ...event,
            logId: null,
            orderSnapshot: {
                orderCode: "BH00010",
                customerName: "Khách preloaded",
                deliveryAddress: "99 Đường B",
                deliveryPersonName: "Tài xế X",
            },
        }]);

        expect(result.recipients).toHaveLength(1);
        expect(tx.order.findUnique).not.toHaveBeenCalled();
        expect(tx.orderStatusLog.findUnique).not.toHaveBeenCalled();
        expect(tx.notificationEvent.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                snapshot: expect.objectContaining({
                    orderCode: "BH00010",
                    customerName: "Khách preloaded",
                    deliveryAddress: "99 Đường B",
                    currentDeliveryPersonName: "Tài xế X",
                }),
            }),
        }));
    });
});
