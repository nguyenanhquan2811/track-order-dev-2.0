"use client";

import styles from "./page.module.css";
import { useEffect, useState, useMemo } from "react";
import { NotificationItem, TypeNotification, OrderStatus, PaymentStatus } from "@/modules/orders/types";
import { PAYMENT_LABELS, STATUS_LABELS, TYPENOTIFICATION_LABELS } from "@/modules/orders/transitions";
import {
    Bell,
    CheckCheck,
    Search,
    Filter,
    PackagePlus,
    Truck,
    CreditCard,
    UserCheck,
    MapPin,
    Edit3,
    Trash2,
    Inbox,
    AlertTriangle,
    Info,
} from "lucide-react";
import Link from "next/link";

export default function NotificationPage() {
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [filterRead, setFilterRead] = useState<"all" | "unread" | "read">("all");
    const [filterType, setFilterType] = useState<string>("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [nextCursor, setNextCursor] = useState<number | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [isMarkingAll, setIsMarkingAll] = useState(false);

    // ==== Fetch initial notifications ====
    useEffect(() => {
        setIsLoading(true);
        fetch('/api/notifications?limit=30')
            .then((res) => res.json())
            .then((data: any) => {
                const fetchedList: NotificationItem[] = data.data || [];
                setNotifications(fetchedList);
                setUnreadCount(fetchedList.filter((n) => !n.isRead).length);
                setNextCursor(data.nextCursor || null);
            })
            .catch(console.error)
            .finally(() => setIsLoading(false));
    }, []);

    // ==== Listen realtime notification event ====
    useEffect(() => {
        const handler = (e: CustomEvent) => {
            const newItem = e.detail as NotificationItem;
            setNotifications((prev) => [newItem, ...prev]);
            if (!newItem.isRead) setUnreadCount((c) => c + 1);
        };
        window.addEventListener('order_realtime_notification', handler as EventListener);
        return () => window.removeEventListener('order_realtime_notification', handler as EventListener);
    }, []);

    // ==== Mark all as read ====
    const handleMarkAllRead = async () => {
        if (unreadCount === 0 || isMarkingAll) return;
        setIsMarkingAll(true);
        try {
            await fetch('/api/notifications', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ markAll: true }),
            });
            setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
            setUnreadCount(0);
        } catch (error) {
            console.error('Error marking all as read:', error);
        } finally {
            setIsMarkingAll(false);
        }
    };

    // ==== Mark single notification as read on click ====
    const handleItemClick = async (item: NotificationItem) => {
        if (!item.isRead) {
            setUnreadCount((c) => Math.max(0, c - 1));
            setNotifications((prev) =>
                prev.map((n) => (n.notificationId === item.notificationId ? { ...n, isRead: true } : n))
            );
            try {
                await fetch('/api/notifications', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ notificationId: item.notificationId }),
                });
            } catch (error) {
                console.error('Error marking notification as read:', error);
            }
        }
    };

    // ==== Load more notifications ====
    const handleLoadMore = async () => {
        if (!nextCursor || isLoadingMore) return;
        setIsLoadingMore(true);
        try {
            const res = await fetch(`/api/notifications?limit=30&cursor=${nextCursor}`);
            const data = await res.json();
            const newList: NotificationItem[] = data.data || [];
            setNotifications((prev) => [...prev, ...newList]);
            setUnreadCount((prev) => prev + newList.filter((n) => !n.isRead).length);
            setNextCursor(data.nextCursor || null);
        } catch (error) {
            console.error('Error loading more notifications:', error);
        } finally {
            setIsLoadingMore(false);
        }
    };

    // ==== Filtered Notifications List ====
    const filteredNotifications = useMemo(() => {
        return notifications.filter((item) => {
            // 1. Read filter
            if (filterRead === "unread" && item.isRead) return false;
            if (filterRead === "read" && !item.isRead) return false;

            // 2. Type filter
            if (filterType !== "all" && item.typeNotification !== filterType) return false;

            // 3. Search query
            if (searchQuery.trim()) {
                const query = searchQuery.toLowerCase().trim();
                const orderCode = (item.orderCode || "").toLowerCase();
                const creator = (item.creatorName || "").toLowerCase();
                const oldPerson = (item.oldDeliveryPersonName || "").toLowerCase();
                const newPerson = (item.newDeliveryPersonName || "").toLowerCase();

                const matches =
                    orderCode.includes(query) ||
                    creator.includes(query) ||
                    oldPerson.includes(query) ||
                    newPerson.includes(query);

                if (!matches) return false;
            }

            return true;
        });
    }, [notifications, filterRead, filterType, searchQuery]);



    return (
        <div className={styles.container}>
            {/* Header Section */}
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <Bell size={24} className={styles.titleIcon} />
                        Thông báo
                    </h1>
                    <p className={styles.subtitle}>Danh sách thông báo và cập nhật mới nhất từ hệ thống</p>
                </div>

                {/* Button đánh dấu tất cả đã đọc */}
                <div
                    // nếu unreadCount === 0 hoặc isMarkingAll === true thì không cho phép click vào
                    style={{
                        opacity: unreadCount === 0 || isMarkingAll ? 0.5 : 1,
                        cursor: unreadCount === 0 || isMarkingAll ? "not-allowed" : "pointer",
                        border: "none",
                        // không cho phép click vào a
                        pointerEvents: unreadCount === 0 || isMarkingAll ? "none" : "auto",
                    }}
                >
                    {unreadCount > 0 && !isMarkingAll ? (
                        <a
                            href={"/notifications"}
                            onClick={handleMarkAllRead}
                            className={styles.markAllBtn}
                            title="Đánh dấu tất cả là đã đọc"
                        >
                            <CheckCheck size={16} />
                            {isMarkingAll ? "Đang xử lý..." : "Đánh dấu tất cả đã đọc"}
                        </a>
                    ) : (
                        <div className={styles.markAllBtn}>
                            <CheckCheck size={16} />
                            Tất cả thông báo đã được đọc
                        </div>
                    )}
                </div>
            </div>

            {/* Filter Section */}
            <div className={styles.filterCard}>
                <div className={styles.filterRow}>
                    {/* Read status tabs */}
                    <div className={styles.tabsGroup}>
                        <button
                            className={`${styles.tabBtn} ${filterRead === "all" ? styles.activeTab : ""}`}
                            onClick={() => setFilterRead("all")}
                        >
                            Tất cả
                        </button>
                        <button
                            className={`${styles.tabBtn} ${filterRead === "unread" ? styles.activeTab : ""}`}
                            onClick={() => setFilterRead("unread")}
                        >
                            Chưa đọc
                            {unreadCount > 0 && (
                                <span className={styles.badge}>
                                    {unreadCount > 99 ? "99+" : unreadCount}
                                </span>
                            )}
                        </button>
                        <button
                            className={`${styles.tabBtn} ${filterRead === "read" ? styles.activeTab : ""}`}
                            onClick={() => setFilterRead("read")}
                        >
                            Đã đọc
                        </button>
                    </div>

                    {/* Filter controls: search & type dropdown */}
                    <div className={styles.controlsGroup}>
                        {/* Input search */}
                        <div className={styles.searchInputWrapper}>
                            <Search size={16} className={styles.searchIcon} />
                            <input
                                type="text"
                                placeholder="Tìm theo mã đơn, người tạo..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className={styles.searchInput}
                            />
                        </div>

                        {/* Select filter type notification */}
                        <select
                            value={filterType}
                            onChange={(e) => setFilterType(e.target.value)}
                            className={styles.selectInput}
                        >
                            <option value="all">Tất cả loại thông báo</option>
                            {Object.values(TypeNotification).map((type) => (
                                <option key={type} value={type}>
                                    {TYPENOTIFICATION_LABELS[type]}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* Notifications List Section */}
            <div className={styles.listCard}>
                <div className={styles.listHeader}>
                    <h2 className={styles.listTitle}>Danh sách thông báo</h2>
                    <span className={styles.listCount}>
                        Hiển thị {filteredNotifications.length} / {notifications.length} thông báo
                    </span>
                </div>

                <div className={styles.notificationList}>
                    {isLoading ? (
                        <div className={styles.emptyState}>Đang tải thông báo...</div>
                    ) : filteredNotifications.length === 0 ? (
                        <div className={styles.emptyState}>
                            <Inbox size={48} className={styles.emptyIcon} />
                            <p>Không có thông báo nào phù hợp với bộ lọc</p>
                        </div>
                    ) : (
                        filteredNotifications.map((item) => (
                            <div
                                key={item.notificationId}
                                onClick={() => handleItemClick(item)}
                                className={`${styles.notificationItem} ${item.isRead ? styles.notificationItemRead : styles.notificationItemUnread
                                    }`}
                            >

                                <div className={styles.itemContent}>
                                    {getInformationNotification(item)}
                                </div>
                                {!item.isRead && (
                                    <span className={styles.unreadDot} title="Thông báo chưa đọc" />
                                )}
                            </div>
                        ))
                    )}
                </div>

                {nextCursor && (
                    <button
                        onClick={handleLoadMore}
                        disabled={isLoadingMore}
                        className={styles.loadMoreBtn}
                    >
                        {isLoadingMore ? "Đang tải thêm..." : "Tải thêm thông báo"}
                    </button>
                )}
            </div>
        </div>
    );
}

// ==== Icon renderer per notification type ====
const getTypeIcon = (item: NotificationItem) => {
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

// ==== Get information notification (Exported for Narbar and internal usage) ====
export function getInformationNotification(
    item: NotificationItem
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
        const href = item.orderId ? `/orders/${item.orderId}?returnTo=/notifications` : "/orders";
        return (
            <Link
                href={href}
                style={{ textDecoration: "none", color: "inherit", display: "block" }}
                prefetch={false}
            >
                <div
                    style={{ display: "flex", alignItems: "center", gap: "8px" }}
                >
                    {getTypeIcon(item)}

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
                `-> ${STATUS_LABELS[item.toStatus as OrderStatus] || item.toStatus}`
            );
        case TypeNotification.UPDATE_PAYMENT_STATUS:
            return templateNotification(
                "Đổi trạng thái thanh toán",
                `-> ${PAYMENT_LABELS[item.toPayment as PaymentStatus] || item.toPayment}`
            );
        case TypeNotification.UPDATE_DELIVERY_INFO:
            return templateNotification(
                "Đổi thông tin giao hàng",
                "Xem chi tiết thông tin địa chỉ & giao hàng"
            );
        case TypeNotification.UPDATE_DELIVERY_PERSON:
            if (item.oldDeliveryPersonName === undefined && item.newDeliveryPersonName !== undefined) {
                return templateNotification(`${item.newDeliveryPersonName} nhận đơn giao`, "");
            } else if (item.newDeliveryPersonName === undefined && item.oldDeliveryPersonName !== undefined) {
                return templateNotification(`${item.oldDeliveryPersonName} hủy nhận đơn`, "");
            } else if (item.newDeliveryPersonName !== item.oldDeliveryPersonName) {
                return templateNotification(
                    "Đổi người giao hàng",
                    `-> ${item.newDeliveryPersonName}`
                );
            } else {
                return templateNotification(
                    `Thay đổi phân công giao hàng`,
                    `${item.oldDeliveryPersonName ?? ""} - ${item.newDeliveryPersonName ?? ""}`
                );
            }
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
