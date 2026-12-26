import { expect, test } from "vitest";
import {
    OrderDelivery,
    OrderStatus,
    OrderType,
    PaymentStatus,
    type Order,
} from "@prisma/client";
import {
    DEFAULT_NOTIFICATION_RULES,
    NOTIFICATION_EVENT_CATALOG,
    NOTIFICATION_EVENT_CODES,
} from "../catalog";
import {
    deriveOrderNotificationEvents,
    detectOrderChanges,
} from "./orderEvents";
import { PERMISSIONS } from "@/permissions/registry";

/**
 * Tạo order fixture đầy đủ để test pure notification event derivation.
 */
function createOrderFixture(overrides: Partial<Order> = {}): Order {
    return {
        id: 10,
        orderCode: "BH00010",
        customerName: "Khách hàng test",
        orderType: OrderType.NORMAL4,
        orderDelivery: OrderDelivery.DELIVERY,
        salesNote: null,
        orderStatus: OrderStatus.CREATED,
        paymentStatus: PaymentStatus.NOT_CONFIRMED,
        createdAt: new Date("2026-08-13T00:00:00.000Z"),
        updatedAt: new Date("2026-08-13T00:00:00.000Z"),
        slaDeadline: new Date("2026-08-13T04:00:00.000Z"),
        createdById: 1,
        deliveryAddress: null,
        vehicleInfo: null,
        dispatchNote: null,
        procurementNote: null,
        deliveryPersonId: null,
        version: 0,
        deliveredAt: null,
        totalAmount: null,
        parentOrderId: null,
        ...overrides,
    };
}

test("một mutation có thể sinh đồng thời status, payment, delivery-info và driver event", () => {
    // 1. Chuẩn bị input thay đổi bốn nhóm dữ liệu
    const order = createOrderFixture();
    const input = {
        orderId: order.id,
        toStatus: OrderStatus.PREPARING,
        toPayment: PaymentStatus.AWAIT_APPROVAL,
        deliveryAddress: "123 Đường Test",
        deliveryPersonId: 9,
    };

    // 2. Detect và derive event từ cùng một change set
    const changes = detectOrderChanges(order, input);
    const events = deriveOrderNotificationEvents({
        order,
        input,
        changes,
        actor: { id: 2, name: "Người cập nhật" },
        logId: 100,
    });

    // 3. Xác nhận không event nào bị mất do ưu tiên switch
    expect(events.map((event) => event.eventCode)).toEqual([
        NOTIFICATION_EVENT_CODES.ORDER_STATUS_PREPARING,
        NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL,
        NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
        NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
    ]);
});

test("đổi từ tài xế cũ sang tài xế mới tạo reassign event với đủ dữ liệu lịch sử", () => {
    // 1. Chuẩn bị order đã có tài xế
    const order = createOrderFixture({ deliveryPersonId: 8 });
    const input = {
        orderId: order.id,
        toStatus: order.orderStatus,
        deliveryPersonId: 9,
    };

    // 2. Derive event đổi tài xế
    const changes = detectOrderChanges(order, input);
    const [event] = deriveOrderNotificationEvents({
        order,
        input,
        changes,
        actor: { id: 2, name: "Điều phối" },
        logId: 101,
    });

    // 3. Xác nhận event giữ đúng old/new/current driver cho snapshot hiển thị.
    expect(event.eventCode).toBe(NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED);
    expect(event.oldDeliveryPersonId).toBe(8);
    expect(event.newDeliveryPersonId).toBe(9);
    expect(event.currentDeliveryPersonId).toBe(9);
});

test("mọi event trong catalog đều có ít nhất một rule cấu hình mặc định", () => {
    // 1. Lấy tập event code có rule để kiểm tra catalog/settings không tạo dòng chết
    const configuredEventCodes = new Set(
        DEFAULT_NOTIFICATION_RULES.map((rule) => rule.eventCode),
    );

    // 2. Xác nhận từng catalog event đều có policy permission mặc định.
    for (const event of NOTIFICATION_EVENT_CATALOG) {
        expect(configuredEventCodes.has(event.code)).toBe(true);
    }
});

test("catalog tách mô tả cấu hình khỏi fallback dùng cho notification", () => {
    for (const event of NOTIFICATION_EVENT_CATALOG) {
        expect(event.description).toMatch(/^Gửi khi /);
        expect(event.fallbackDescription.trim().length).toBeGreaterThan(0);
        expect(event.fallbackDescription).not.toBe(event.description);
    }
});

test("default rules chỉ có một policy cho mỗi eventCode", () => {
    // 1. Mô phỏng unique constraint eventCode của database.
    const eventCodes = DEFAULT_NOTIFICATION_RULES.map((rule) => rule.eventCode);

    // 2. Đảm bảo migration/seed không xung đột unique constraint một event một policy.
    expect(new Set(eventCodes).size).toBe(eventCodes.length);
});

test("order.created mặc định cho phép delivery nhận đơn chưa phân công", () => {
    const createdRule = DEFAULT_NOTIFICATION_RULES.find(
        (rule) => rule.eventCode === NOTIFICATION_EVENT_CODES.ORDER_CREATED,
    );

    expect(createdRule?.enabled).toBe(true);
    expect(createdRule?.permissionCodes).toContain(PERMISSIONS.ORDER.UPDATE_DELIVERY);
});

test("order.status.created mặc định bật và cho phép delivery nhận đơn mở lại", () => {
    const reopenedRule = DEFAULT_NOTIFICATION_RULES.find(
        (rule) => rule.eventCode === NOTIFICATION_EVENT_CODES.ORDER_STATUS_CREATED,
    );

    expect(reopenedRule?.enabled).toBe(true);
    expect(reopenedRule?.permissionCodes).toContain(PERMISSIONS.ORDER.UPDATE_DELIVERY);
});
