import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { NOTIFICATION_EVENT_CATALOG, NOTIFICATION_EVENT_CODES } from "../catalog";
import { PERMISSIONS } from "@/permissions/registry";
import type { PreparedNotificationRecipient } from "../types";
import {
    buildWebPushPayload,
    getWebPushPayloadByteLength,
    truncateWebPushText,
    WEB_PUSH_BODY_MAX_CODE_POINTS,
    WEB_PUSH_MAX_BYTES,
    WEB_PUSH_TITLE_MAX_CODE_POINTS,
} from "./payload";

function recipient(
    overrides: Partial<PreparedNotificationRecipient> = {},
): PreparedNotificationRecipient {
    return {
        notificationId: 10,
        userId: 20,
        eventId: 30,
        eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
        typeNotification: TypeNotification.UPDATE_ORDER_STATUS,
        createdAt: new Date("2026-08-20T00:00:00.000Z"),
        viewerPermissions: [PERMISSIONS.ORDER.CREATE],
        snapshot: {
            orderId: 40,
            orderCode: "BH00040",
            actorName: "Điều phối A",
            customerName: "Khách hàng A",
            deliveryAddress: "123 Đường A",
            currentDeliveryPersonName: "Tài xế hiện tại",
            fromStatus: OrderStatus.PREPARED,
            fromPayment: PaymentStatus.NOT_CONFIRMED,
            changeNote: null,
            toStatus: OrderStatus.DELIVERED,
            toPayment: PaymentStatus.PAID,
            oldDeliveryPersonName: "Tài xế cũ bí mật",
            newDeliveryPersonName: "Tài xế mới bí mật",
        },
        ...overrides,
    };
}

describe("web push payload formatter", () => {
    it("tạo payload cho toàn bộ catalog dưới giới hạn byte", () => {
        for (const item of NOTIFICATION_EVENT_CATALOG) {
            const payload = buildWebPushPayload(recipient({
                eventCode: item.code,
                typeNotification: item.typeNotification,
                snapshot: {
                    ...recipient().snapshot,
                    toStatus: null,
                    toPayment: null,
                },
            }));

            expect(getWebPushPayloadByteLength(payload)).toBeLessThanOrEqual(WEB_PUSH_MAX_BYTES);
            expect(payload.url.startsWith("/")).toBe(true);
            expect(payload.tag).toBe("order-40");
            expect(payload.body.trim().length, item.code).toBeGreaterThan(0);
            expect(payload.body, item.code).toContain("\n");
        }
    });

    it("lock screen hiển thị tên khách, actor và thay đổi vận hành hữu ích", () => {
        const serialized = JSON.stringify(buildWebPushPayload(recipient()));

        expect(serialized).toContain("Khách hàng A");
        expect(serialized).toContain("Điều phối A");
        expect(serialized).toContain("Đã soạn");
        expect(serialized).toContain("Đã giao");
        expect(serialized).not.toContain("Tài xế cũ bí mật");
        expect(serialized).not.toContain("Tài xế mới bí mật");
        expect(serialized).not.toContain("123 Đường A");
    });

    it("chọn đúng trạng thái theo loại event khi snapshot có cả status và payment", () => {
        const statusPayload = buildWebPushPayload(recipient());
        const paymentPayload = buildWebPushPayload(recipient({
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID,
            typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
        }));

        expect(statusPayload.body).toContain("Trạng thái: Đã giao");
        expect(statusPayload.body).toContain("chuyển từ Đã soạn");
        expect(paymentPayload.body).toContain("Thanh toán: Đã thanh toán");
        expect(paymentPayload.body).toContain("chuyển từ Chưa thanh toán");
    });

    it("truncate Unicode mà không tạo nửa surrogate pair", () => {
        const value = "📦".repeat(100);
        const title = truncateWebPushText(value, WEB_PUSH_TITLE_MAX_CODE_POINTS);
        const body = truncateWebPushText(value, WEB_PUSH_BODY_MAX_CODE_POINTS);

        expect(Array.from(title)).toHaveLength(WEB_PUSH_TITLE_MAX_CODE_POINTS);
        expect(Array.from(body)).toHaveLength(100);
        expect(title.endsWith("…")).toBe(true);
        expect(title).not.toContain("�");
    });

    it("giới hạn title dài và deep-link đơn đã xóa về danh sách", () => {
        const payload = buildWebPushPayload(recipient({
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_DELETED,
            typeNotification: TypeNotification.DELETE_ORDER,
            snapshot: {
                ...recipient().snapshot,
                orderCode: "BH".padEnd(500, "9"),
            },
        }));

        expect(Array.from(payload.title).length).toBeLessThanOrEqual(WEB_PUSH_TITLE_MAX_CODE_POINTS);
        expect(payload.url).toBe("/orders");
        expect(getWebPushPayloadByteLength(payload)).toBeLessThanOrEqual(WEB_PUSH_MAX_BYTES);
    });

    it("order.created mở list search thay vì deep-link chi tiết ngoài scope", () => {
        const payload = buildWebPushPayload(recipient({
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            typeNotification: TypeNotification.CREATE_ORDER,
            snapshot: {
                ...recipient().snapshot,
                orderCode: "BH 0040",
            },
        }));

        expect(payload.url).toBe("/orders?search=BH%200040");
    });
});
