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
import { NotificationItem, TypeNotification, OrderStatus } from "@/modules/orders/types";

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
        case TypeNotification.COMPLAINT_ACTIVITY:
            if (item.eventCode === "complaint.cancelled") {
                return <AlertTriangle size={20} className={`${styles.icon} ${styles.iconDanger}`} />;
            }
            if (item.eventCode === "complaint.processing") {
                return <PackagePlus size={20} className={`${styles.icon} ${styles.iconUnread}`} />;
            }
            if (item.eventCode === "complaint.resolved") {
                return <AlertTriangle size={20} className={`${styles.icon} ${styles.iconSuccess}`} />;
            }
            return <AlertTriangle size={20} className={`${styles.icon} ${styles.iconWarning}`} />;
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

    // Nội dung đã được server dựng từ viewerPermissions; mọi bề mặt chỉ render cùng một nguồn.
    const { title, label, description } = item.presentation;
    return (
        <Link
            href={item.targetUrl}
            style={{ textDecoration: "none", color: "inherit", display: "block" }}
            prefetch={false}
        >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {styles ? getTypeIcon(item, styles) : null}

                <div style={{ display: "flex", flexDirection: "column" }}>
                    <strong
                        style={{
                            color: "var(--color-primary)",
                            fontSize: "15px",
                            display: "block",
                            lineHeight: "1.4",
                        }}
                    >
                        {title}
                    </strong>
                    <span
                        style={{
                            color: "var(--color-text)",
                            fontSize: "13.5px",
                            fontWeight: "600",
                            display: "block",
                            marginTop: "2px",
                        }}
                    >
                        {label}
                    </span>
                    <span
                        style={{
                            fontSize: "13px",
                            color: "var(--color-muted)",
                            display: "block",
                            marginTop: "2px",
                        }}
                    >
                        {description}
                    </span>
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
}
