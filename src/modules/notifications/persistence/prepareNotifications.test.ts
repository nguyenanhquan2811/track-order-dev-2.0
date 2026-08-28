import { OrderStatus, PaymentStatus, Prisma, TypeNotification } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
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
            findUnique: vi.fn().mockResolvedValue({
                enabled: true,
                excludeActor: true,
                permissionRequirements: [{ permission: { code: PERMISSIONS.ORDER.VIEW_DETAIL } }],
            }),
        },
        user: {
            findMany: vi.fn().mockResolvedValue([{
                id: 2,
                role: {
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
        expect(tx.pushDelivery.createManyAndReturn).toHaveBeenCalledTimes(2);
    });
});
