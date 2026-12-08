import { TypeNotification } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { NOTIFICATION_EVENT_CODES } from "./catalog";
import { buildNotificationTargetUrl } from "./target";

describe("buildNotificationTargetUrl", () => {
    it.each([
        NOTIFICATION_EVENT_CODES.ORDER_CREATED,
        NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
        NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
        NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
        NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED,
    ])("đưa %s về list search an toàn cho collection scope", (eventCode) => {
        expect(buildNotificationTargetUrl({
            eventCode,
            orderId: 10,
            orderCode: "BH 001/26",
        })).toBe("/orders?search=BH%20001%2F26");
    });

    it("đưa event thông thường tới trang chi tiết", () => {
        expect(buildNotificationTargetUrl({
            eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERED,
            orderId: 10,
            orderCode: "BH0010",
        })).toBe("/orders/10");
    });

    it("gửi Thu Mua về production queue và Sales về order detail", () => {
        const orderId = 10;
        expect(buildNotificationTargetUrl({ eventCode: NOTIFICATION_EVENT_CODES.ORDER_PRODUCTION_CUT_ORDER_CREATED, orderId }))
            .toBe("/orders/production");
        expect(buildNotificationTargetUrl({ eventCode: NOTIFICATION_EVENT_CODES.ORDER_STATUS_NO_STOCK, orderId }))
            .toBe("/orders/10");
    });

    it("đưa đơn đã xóa và dữ liệu legacy thiếu order về danh sách", () => {
        expect(buildNotificationTargetUrl({
            typeNotification: TypeNotification.DELETE_ORDER,
            orderId: 10,
        })).toBe("/orders");
        expect(buildNotificationTargetUrl({})).toBe("/orders");
    });
});
