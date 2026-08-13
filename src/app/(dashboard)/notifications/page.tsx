"use client";

import styles from "./page.module.css";
import { useEffect, useState, useMemo, useRef } from "react";
import { NotificationItem, TypeNotification } from "@/modules/orders/types";
import { TYPENOTIFICATION_LABELS } from "@/modules/orders/transitions";
import { Bell, CheckCheck, Search, Inbox } from "lucide-react";
import { getInformationNotification } from "@/modules/realtime/context/notificationHelpers";

interface NotificationResponse {
    data?: NotificationItem[];
    nextCursor?: number | null;
    totalUnread?: number;
}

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
    const knownNotificationIds = useRef(new Set<number>());

    // ==== Fetch initial notifications ====
    useEffect(() => {
        fetch('/api/notifications?limit=30')
            .then(async (res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then((data: NotificationResponse) => {
                const fetchedList: NotificationItem[] = data.data || [];
                knownNotificationIds.current = new Set(fetchedList.map(item => item.notificationId));
                setNotifications(fetchedList);
                // FIX UX: dùng totalUnread từ DB
                setUnreadCount(typeof data.totalUnread === 'number' ? data.totalUnread : fetchedList.filter((n) => !n.isRead).length);
                setNextCursor(data.nextCursor || null);
            })
            .catch(console.error)
            .finally(() => setIsLoading(false));
    }, []);

    // ==== Listen realtime notification event ====
    useEffect(() => {
        const handler = (e: CustomEvent) => {
            const newItem = e.detail as NotificationItem;
            if (knownNotificationIds.current.has(newItem.notificationId)) return;

            knownNotificationIds.current.add(newItem.notificationId);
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
        // Optimistic update
        const prevNotifications = notifications;
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
        try {
            const res = await fetch('/api/notifications', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ markAll: true }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            // Sync badge Navbar
            window.dispatchEvent(new CustomEvent('notification_read_sync', {
                detail: { type: 'all' }
            }));
        } catch (error) {
            console.error('Error marking all as read:', error);
            // Rollback optimistic update
            setNotifications(prevNotifications);
            setUnreadCount(prevNotifications.filter(n => !n.isRead).length);
        } finally {
            setIsMarkingAll(false);
        }
    };

    // ==== Mark single notification as read on click ====
    const handleItemClick = async (item: NotificationItem) => {
        if (!item.isRead) {
            // Optimistic update
            setUnreadCount((c) => Math.max(0, c - 1));
            setNotifications((prev) =>
                prev.map((n) => (n.notificationId === item.notificationId ? { ...n, isRead: true } : n))
            );
            try {
                const res = await fetch('/api/notifications', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ notificationId: item.notificationId }),
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                // Sync badge Navbar
                window.dispatchEvent(new CustomEvent('notification_read_sync', {
                    detail: { type: 'single', notificationId: item.notificationId }
                }));
            } catch (error) {
                console.error('Error marking notification as read:', error);
                // Rollback optimistic update
                setUnreadCount((c) => c + 1);
                setNotifications((prev) =>
                    prev.map((n) => (n.notificationId === item.notificationId ? { ...n, isRead: false } : n))
                );
            }
        }
    };

    // ==== Load more notifications ====
    const handleLoadMore = async () => {
        if (!nextCursor || isLoadingMore) return;
        setIsLoadingMore(true);
        try {
            const res = await fetch(`/api/notifications?limit=30&cursor=${nextCursor}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            const newList: NotificationItem[] = data.data || [];
            newList.forEach(item => knownNotificationIds.current.add(item.notificationId));
            setNotifications((prev) => {
                const existingIds = new Set(prev.map(n => n.notificationId));
                const unique = newList.filter(n => !existingIds.has(n.notificationId));
                return [...prev, ...unique];
            });
            setNextCursor(data.nextCursor || null); // cursor cho lần load tiếp theo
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
                    style={{
                        opacity: unreadCount === 0 || isMarkingAll ? 0.5 : 1,
                        cursor: unreadCount === 0 || isMarkingAll ? "not-allowed" : "pointer",
                        border: "none",
                        pointerEvents: unreadCount === 0 || isMarkingAll ? "none" : "auto",
                    }}
                >
                    {/* dùng button thay vì <a href> tránh navigation làm gián đoạn PATCH request */}
                    {unreadCount > 0 && !isMarkingAll ? (
                        <button
                            onClick={handleMarkAllRead}
                            className={styles.markAllBtn}
                            title="Đánh dấu tất cả là đã đọc"
                        >
                            <CheckCheck size={16} />
                            {isMarkingAll ? "Đang xử lý..." : "Đánh dấu tất cả đã đọc"}
                        </button>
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
