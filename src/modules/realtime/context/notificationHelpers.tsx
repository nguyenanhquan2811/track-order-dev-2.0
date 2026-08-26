/**
 * notificationHelpers.tsx
 * 
 * Các hàm helper để render nội dung thông báo.
 * File này được import bởi Navbar, RealtimeToast và trang notification.
 * Tách riêng để tránh coupling giữa Navbar/Toast với page component.
 */

import React from "react";
import Link from "next/link";
import {
    PackagePlus,
    Truck,
    CreditCard,
    UserCheck,
    MapPin,
    Edit3,
    Trash2,
    Info,
    AlertTriangle,
} from "lucide-react";
import { NotificationItem, TypeNotification, OrderStatus, PaymentStatus } from "@/modules/orders/types";
import { PAYMENT_LABELS, STATUS_LABELS } from "@/modules/orders/transitions";

// ==== Icon renderer per notification type ====
export const getTypeIcon = (item: NotificationItem, styles: Record<string, string>) => {
    if (item.toStatus === OrderStatus.NO_STOCK || item.toStatus === OrderStatus.CANCELLED) {
        return <AlertTriangle size={20} className={`${styles.icon} ${styles.iconDanger}`} />;
    }
    switch (item.typeNotification) {
        case TypeNotification.CREATE_ORDER:
            return <PackagePlus size={20} className={`${styles.icon} ${styles.iconUnread}`} />;
        case TypeNotification.UPDATE_ORDER_STATUS:
            return <Truck size={20} className={`${styles.icon} ${styles.iconWarning}`} />;
        case TypeNotification.UPDATE_PAYMENT_STATUS:
            return <CreditCard size={20} className={`${styles.icon} ${styles.iconSuccess}`} />;
        case TypeNotification.UPDATE_DELIVERY_PERSON:
            return <UserCheck size={20} className={`${styles.icon} ${styles.iconUnread}`} />;
        case TypeNotification.UPDATE_DELIVERY_INFO:
            return <MapPin size={20} className={`${styles.icon} ${styles.iconUnread}`} />;
        case TypeNotification.UPDATE_ORDER_BASIC_INFO:
            return <Edit3 size={20} className={`${styles.icon} ${styles.iconUnread}`} />;
        case TypeNotification.DELETE_ORDER:
            return <Trash2 size={20} className={`${styles.icon} ${styles.iconDanger}`} />;
        default:
            return <Info size={20} className={`${styles.icon} ${styles.iconUnread}`} />;
    }
};

// ==== Get information notification — dùng chung cho Navbar, Toast và trang notification ====
export function getInformationNotification(
    item: NotificationItem,
    styles?: Record<string, string>
): React.ReactNode {
    const dateTimeNotification = item?.createdAt
        ? new Date(item.createdAt).toLocaleString("vi-VN", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
        })
        : "";

    const templateNotification = (header: string, description: string) => {
        // FIX UX: Toast xóa đơn điều hướng đến /orders thay vì /orders/{id} đã không tồn tại
        const isDeleteOrder = item.typeNotification === TypeNotification.DELETE_ORDER;
        const href = isDeleteOrder
            ? "/orders"
            : (item.orderId ? `/orders/${item.orderId}?returnTo=/notifications` : "/orders");

        return (
            <Link
                href={href}
                style={{ textDecoration: "none", color: "inherit", display: "block" }}
                prefetch={false}
            >
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    {styles ? getTypeIcon(item, styles) : null}

                    <div style={{ display: "flex", flexDirection: "column" }}>
                        <span
                            style={{
                                color: "var(--color-text)",
                                fontSize: "15px",
                                fontWeight: "600",
                                display: "block",
                                lineHeight: "1.4",
                            }}
                        >
                            {item.orderCode && (
                                <strong style={{ color: "var(--color-primary)", marginRight: "6px" }}>
                                    {item.orderCode}
                                </strong>
                            )}
                            <br />
                            {header}
                        </span>
                        {description && (
                            <span
                                style={{
                                    fontSize: "13.5px",
                                    color: "var(--color-muted)",
                                    display: "block",
                                    marginTop: "2px",
                                }}
                            >
                                {description}
                            </span>
                        )}
                        <span
                            style={{
                                fontSize: "12px",
                                fontStyle: "italic",
                                color: "var(--color-muted)",
                                display: "block",
                                marginTop: "4px",
                            }}
                        >
                            {dateTimeNotification}
                        </span>
                    </div>
                </div>
            </Link>
        );
    };

    switch (item.typeNotification) {
        case TypeNotification.CREATE_ORDER:
            return templateNotification(
                `Tạo bởi ${item.creatorName || "Hệ thống"}`,
                "Xem chi tiết đơn hàng ngay"
            );
        case TypeNotification.UPDATE_ORDER_STATUS:
            if (item.toStatus === OrderStatus.NO_STOCK) {
                return templateNotification("Đơn bị thiếu hàng!", "Xem chi tiết đơn hàng để xử lý");
            }
            if (item.toStatus === OrderStatus.CANCELLED) {
                return templateNotification(
                    `Đơn hàng đã bị hủy bởi ${item.creatorName || "người dùng"}`,
                    ""
                );
            }
            return templateNotification(
                "Đổi trạng thái vận chuyển",
                `Chuyển sang ${STATUS_LABELS[item.toStatus as OrderStatus] || "trạng thái mới"}`
            );
        case TypeNotification.UPDATE_PAYMENT_STATUS:
            return templateNotification(
                "Đổi trạng thái thanh toán",
                `Chuyển sang ${PAYMENT_LABELS[item.toPayment as PaymentStatus] || "trạng thái mới"}`
            );
        case TypeNotification.UPDATE_DELIVERY_INFO:
            return templateNotification(
                "Đổi thông tin giao hàng",
                "Xem chi tiết thông tin địa chỉ & giao hàng"
            );
        case TypeNotification.UPDATE_DELIVERY_PERSON:
            if (item.oldDeliveryPersonName === undefined && item.newDeliveryPersonName !== undefined) {
                return templateNotification(`${item.newDeliveryPersonName} nhận giao hàng`, "");
            } else if (item.oldDeliveryPersonName !== undefined && item.newDeliveryPersonName === undefined) {
                if (item.creatorName === item.oldDeliveryPersonName) {
                    return templateNotification(`${item.oldDeliveryPersonName} huỷ giao hàng`, "");
                } else {
                    return templateNotification(
                        "Huỷ gán giao hàng",
                        `${item.creatorName} đã huỷ gán đơn hàng cho ${item.oldDeliveryPersonName}`);
                }
            } else if (item.newDeliveryPersonName !== item.oldDeliveryPersonName) {
                if (item.creatorName === item.newDeliveryPersonName) {
                    return templateNotification(
                        `${item.newDeliveryPersonName} nhận giao hàng`, ""
                    );
                } else {
                    return templateNotification(
                        "Đổi người giao hàng",
                        `Từ ${item.oldDeliveryPersonName} sang ${item.newDeliveryPersonName}`
                    );
                }
            } // nếu new bằng old => thì không làm gì vì không có gì thay đổi
            break;
        case TypeNotification.UPDATE_ORDER_BASIC_INFO:
            return templateNotification("Đổi thông tin cơ bản", "Xem chi tiết đơn hàng ngay");
        case TypeNotification.DELETE_ORDER:
            return templateNotification(
                `Đơn hàng đã bị xóa bởi ${item.creatorName || "người dùng"}`,
                ""
            );
        default:
            return templateNotification("Cập nhật mới", "Xem chi tiết đơn hàng");
    }
}
