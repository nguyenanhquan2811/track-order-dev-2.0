import { OrderStatus, PaymentStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "@/permissions/registry";
import { NOTIFICATION_EVENT_CODES } from "./catalog";
import type { NotificationEventSnapshot } from "./types";
import {
    buildNotificationBody,
    buildNotificationPresentation,
    NOTIFICATION_BODY_MAX_CODE_POINTS,
} from "./presentation";

const snapshot: NotificationEventSnapshot = {
    orderId: 10,
    orderCode: "ORD-10",
    actorName: "Người cập nhật",
    customerName: "Khách hàng A",
    deliveryAddress: "123 Nguyễn Văn A, Phường B, Thành phố C",
    currentDeliveryPersonName: "Tài xế D",
    fromStatus: OrderStatus.CREATED,
    fromPayment: PaymentStatus.NOT_CONFIRMED,
    changeNote: null,
    toStatus: OrderStatus.DELIVERING,
    toPayment: PaymentStatus.PAID,
    oldDeliveryPersonName: null,
    newDeliveryPersonName: "Tài xế D",
};

describe("notification presentation theo viewerPermissions", () => {
    it("ưu tiên order:create và hiển thị mã đơn cùng tên khách", () => {
        const presentation = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
            snapshot,
            [
                PERMISSIONS.ORDER.UPDATE_DELIVERY,
                PERMISSIONS.ORDER.UPDATE_INFOR,
                PERMISSIONS.ORDER.CREATE,
            ],
        );

        expect(presentation).toEqual({
            title: "ORD-10: Khách hàng A",
            label: "Trạng thái: Đang giao",
            description: "Người cập nhật chuyển từ Đã tạo.",
        });
    });

    it("payment:approve dùng cùng presentation với quyền tạo đơn", () => {
        const presentation = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_AWAIT_APPROVAL,
            snapshot,
            [PERMISSIONS.PAYMENT.APPROVE, PERMISSIONS.ORDER.UPDATE_INFOR],
        );

        expect(presentation.title).toBe("ORD-10: Khách hàng A");
        expect(presentation.label).toBe("Thanh toán: Chờ duyệt");
    });

    it("order:update:infor hiển thị người giao hiện tại và fallback chưa gán", () => {
        const assigned = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
            snapshot,
            [PERMISSIONS.ORDER.UPDATE_INFOR],
        );
        const unassigned = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
            { ...snapshot, currentDeliveryPersonName: null },
            [PERMISSIONS.ORDER.UPDATE_INFOR],
        );

        expect(assigned.title).toBe("ORD-10: Tài xế D");
        expect(unassigned.title).toBe("ORD-10: chưa gán");
    });

    it("order:update:delivery đưa địa chỉ rút gọn vào label và mô tả đúng trường thay đổi", () => {
        const longAddress = "📦".repeat(300);
        const presentation = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
            {
                ...snapshot,
                deliveryAddress: longAddress,
                oldDeliveryAddress: "Địa chỉ cũ",
                newDeliveryAddress: longAddress,
            },
            [PERMISSIONS.ORDER.UPDATE_DELIVERY],
        );
        const body = buildNotificationBody(presentation);

        expect(presentation.title).toBe("ORD-10");
        expect(presentation.label.endsWith("…")).toBe(true);
        expect(presentation.label).not.toContain("�");
        expect(presentation.description).toBe("Cập nhật bởi Người cập nhật.");
        expect(Array.from(body).length).toBeLessThanOrEqual(NOTIFICATION_BODY_MAX_CODE_POINTS);
    });

    it("delivery thấy nhãn tạo đơn thay vì địa chỉ ở event order.created", () => {
        const presentation = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            snapshot,
            [PERMISSIONS.ORDER.UPDATE_DELIVERY],
        );

        expect(presentation.title).toBe("ORD-10");
        expect(presentation.label).toBe("Đơn hàng mới");
        expect(presentation.description).toBe("Người cập nhật tạo đơn · Đã thanh toán.");
    });

    it("order.created với trạng thái CUT_ORDER_CREATED hiển thị tạo đơn (Lệnh cắt)", () => {
        const presentation = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            { ...snapshot, toStatus: OrderStatus.CUT_ORDER_CREATED },
            [PERMISSIONS.ORDER.UPDATE_INFOR],
        );

        expect(presentation.label).toBe("Đơn hàng mới");
        expect(presentation.description).toBe("Người cập nhật tạo đơn (Lệnh cắt) · Đã thanh toán.");
    });

    it("phân biệt thiếu dữ liệu thật với snapshot cũ", () => {
        const missingAddress = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
            { ...snapshot, deliveryAddress: null },
            [PERMISSIONS.ORDER.UPDATE_DELIVERY],
        );
        const legacySnapshot = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
            { ...snapshot, deliveryAddress: undefined },
            [PERMISSIONS.ORDER.UPDATE_DELIVERY],
        );

        expect(missingAddress.label).toBe("Chưa có địa chỉ");
        expect(legacySnapshot.label).toBe("Thông tin giao hàng");
    });

    it("role tùy chỉnh không khớp nhóm dùng fallback mã đơn và catalog", () => {
        const presentation = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
            snapshot,
            [PERMISSIONS.PAYMENT.VIEW],
        );

        expect(presentation.title).toBe("ORD-10");
        expect(presentation.label).toBe("Hoạt động thanh toán");
        expect(presentation.description).toBe("Người cập nhật: Chưa thanh toán → Đã thanh toán.");
    });

    it("mô tả rõ chuyển trạng thái, thanh toán và ghi chú vận hành", () => {
        const status = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
            { ...snapshot, changeNote: "Ưu tiên giao trước 15 giờ" },
            [PERMISSIONS.ORDER.CREATE],
        );
        const payment = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID,
            snapshot,
            [PERMISSIONS.PAYMENT.APPROVE],
        );

        expect(status.description).toContain("chuyển từ Đã tạo");
        expect(status.description).toContain("Ưu tiên giao trước 15 giờ");
        expect(payment.description).toBe("Người cập nhật chuyển từ Chưa thanh toán.");
    });

    it("mô tả cụ thể thao tác gán, hủy gán và đổi tài xế", () => {
        const assigned = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_ASSIGNED,
            snapshot,
            [PERMISSIONS.ORDER.UPDATE_INFOR],
        );
        const unassigned = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_UNASSIGNED,
            { ...snapshot, oldDeliveryPersonName: "Tài xế C", newDeliveryPersonName: null },
            [PERMISSIONS.ORDER.UPDATE_INFOR],
        );
        const reassigned = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_PERSON_REASSIGNED,
            { ...snapshot, oldDeliveryPersonName: "Tài xế C", newDeliveryPersonName: "Tài xế D" },
            [PERMISSIONS.ORDER.UPDATE_INFOR],
        );

        expect(assigned.label).toBe("Người giao: Tài xế D");
        expect(assigned.description).toBe("Phân công bởi Người cập nhật.");
        expect(unassigned.label).toBe("Đã gỡ người giao");
        expect(unassigned.description).toBe("Người giao trước: Tài xế C · thực hiện bởi Người cập nhật.");
        expect(reassigned.label).toBe("Người giao thay đổi");
        expect(reassigned.description).toBe("Người cập nhật: Tài xế C → Tài xế D.");
    });

    it("mô tả từng trường giao hàng thay đổi cùng giá trị mới", () => {
        const presentation = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELIVERY_INFO_UPDATED,
            {
                ...snapshot,
                oldDeliveryAddress: "Địa chỉ cũ",
                newDeliveryAddress: "Địa chỉ mới",
                oldVehicleInfo: null,
                newVehicleInfo: "Xe tải 51C-12345",
                oldDispatchNote: "Giao sáng",
                newDispatchNote: "Giao trước 15 giờ",
            },
            [PERMISSIONS.ORDER.CREATE],
        );

        expect(presentation.description).toContain("địa chỉ → “Địa chỉ mới”");
        expect(presentation.description).toContain("phương tiện → “Xe tải 51C-12345”");
        expect(presentation.description).toContain("ghi chú điều phối → “Giao trước 15 giờ”");
        expect(Array.from(buildNotificationBody(presentation)).length)
            .toBeLessThanOrEqual(NOTIFICATION_BODY_MAX_CODE_POINTS);
    });

    it("dùng nội dung audit cụ thể cho cập nhật cơ bản và hoạt động thanh toán", () => {
        const basic = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_BASIC_INFO_UPDATED,
            { ...snapshot, changeNote: "Thay đổi khách “A” → “B”; giá trị đơn 1.000.000đ → 1.200.000đ" },
            [PERMISSIONS.ORDER.CREATE],
        );
        const paymentActivity = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.PAYMENT_ACTIVITY,
            {
                ...snapshot,
                changeNote: "Nhận giao dịch 1.200.000đ, mã ORD10; cần kế toán kiểm tra",
                toPayment: PaymentStatus.AWAIT_APPROVAL,
            },
            [PERMISSIONS.PAYMENT.APPROVE],
        );

        expect(basic.description).toContain("khách “A” → “B”");
        expect(basic.description).toContain("giá trị đơn 1.000.000đ → 1.200.000đ");
        expect(paymentActivity.description).toContain("1.200.000đ");
        expect(paymentActivity.description).toContain("ORD10");
    });

    it("tóm tắt đủ ngữ cảnh khi tạo và xóa đơn", () => {
        const created = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_CREATED,
            snapshot,
            [PERMISSIONS.ORDER.CREATE],
        );
        const deleted = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_DELETED,
            snapshot,
            [PERMISSIONS.ORDER.UPDATE_INFOR],
        );

        expect(buildNotificationBody(created)).toBe(
            "Đơn hàng mới\nNgười cập nhật tạo đơn · Đã thanh toán.",
        );
        expect(buildNotificationBody(deleted)).toBe(
            "Đơn hàng đã xóa\nThực hiện bởi Người cập nhật · trạng thái cuối: Đang giao.",
        );
    });

    it("không lặp lại kết quả ở nhãn và mô tả khi ghép nội dung hoàn chỉnh", () => {
        const status = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_STATUS_DELIVERING,
            { ...snapshot, fromStatus: OrderStatus.PREPARED },
            [PERMISSIONS.ORDER.CREATE],
        );
        const payment = buildNotificationPresentation(
            NOTIFICATION_EVENT_CODES.ORDER_PAYMENT_PAID,
            snapshot,
            [PERMISSIONS.PAYMENT.APPROVE],
        );

        expect(buildNotificationBody(status)).toBe(
            "Trạng thái: Đang giao\nNgười cập nhật chuyển từ Đã soạn.",
        );
        expect(buildNotificationBody(payment)).toBe(
            "Thanh toán: Đã thanh toán\nNgười cập nhật chuyển từ Chưa thanh toán.",
        );
    });
});
