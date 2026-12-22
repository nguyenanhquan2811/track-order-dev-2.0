"use client";

import styles from "./page.module.css";
import { useState, useMemo, useCallback } from "react";
import { NotificationItem, TypeNotification } from "@/modules/orders/types";
import { TYPENOTIFICATION_LABELS } from "@/modules/orders/transitions";
import { Bell, CheckCheck, Search, Inbox } from "lucide-react";
import { getInformationNotification } from "@/modules/realtime/context/notificationHelpers";
import { useNotifications } from "@/shared/context/NotificationContext";
import { useInfiniteScrollTrigger } from "@/shared/hooks/useInfiniteScrollTrigger";
import { InfiniteScrollFooter } from "@/shared/components/InfiniteScrollFooter";
import Loading from "@/shared/components/Loading";

export default function NotificationPage() {
    const {
        state: { items: notifications, unreadCount, nextCursor },
        markRead,
        markAllRead,
        loadMore,
        isLoadingMore,
    } = useNotifications();
    const [filterRead, setFilterRead] = useState<"all" | "unread" | "read">("all");
    const [filterType, setFilterType] = useState<string>("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [isMarkingAll, setIsMarkingAll] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");
    const [loadMoreError, setLoadMoreError] = useState(false);

    // ==== Mark all as read ====
    const handleMarkAllRead = async () => {
        if (unreadCount === 0 || isMarkingAll) return;
        setErrorMessage("");
        setIsMarkingAll(true);
        try {
            await markAllRead();
        } catch {
            setErrorMessage("Không thể đánh dấu thông báo. Vui lòng thử lại.");
        } finally {
            setIsMarkingAll(false);
        }
    };

    // ==== Mark single notification as read on click ====
    const handleItemClick = async (item: NotificationItem) => {
        if (!item.isRead) {
            try {
                await markRead(item.notificationId);
            } catch {
                setErrorMessage("Không thể đánh dấu thông báo. Vui lòng thử lại.");
            }
        }
    };

    // ==== Load more notifications ====
    const handleLoadMore = useCallback(async (retry = false) => {
        if (!nextCursor || isLoadingMore || (loadMoreError && !retry)) return;
        setLoadMoreError(false);
        setErrorMessage("");
        try {
            await loadMore();
        } catch {
            setLoadMoreError(true);
            setErrorMessage("Không thể tải thêm thông báo. Vui lòng thử lại.");
        }
    }, [nextCursor, isLoadingMore, loadMoreError, loadMore]);

    const sentinelRef = useInfiniteScrollTrigger({
        hasMore: Boolean(nextCursor),
        isLoading: isLoadingMore,
        hasError: loadMoreError,
        onLoadMore: () => {
            void handleLoadMore();
        },
        rootMargin: "0px 0px 600px 0px",
    });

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
                    {unreadCount > 0 ? (
                        <button
                            onClick={handleMarkAllRead}
                            className={styles.markAllBtn}
                            disabled={isMarkingAll}
                            title="Đánh dấu tất cả là đã đọc"
                        >
                            {isMarkingAll ? (
                                <Loading variant="inline" size="sm" label="Đang xử lý..." />
                            ) : (
                                <>
                                    <CheckCheck size={16} />
                                    Đánh dấu tất cả đã đọc
                                </>
                            )}
                        </button>
                    ) : (
                        <div className={styles.markAllBtn}>
                            <CheckCheck size={16} />
                            Tất cả thông báo đã được đọc
                        </div>
                    )}
                </div>
            </div>

            {errorMessage && <p className={styles.errorMessage} role="alert">{errorMessage}</p>}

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
                    {filteredNotifications.length === 0 ? (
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

                <InfiniteScrollFooter
                    sentinelRef={sentinelRef}
                    isLoading={isLoadingMore}
                    hasMore={Boolean(nextCursor)}
                    hasError={loadMoreError}
                    loadedCount={notifications.length}
                    loadingText="Đang tải thêm thông báo…"
                    errorText="Không thể tải thêm thông báo."
                    endText={
                        notifications.length > 0
                            ? `Đã hiển thị tất cả ${notifications.length} thông báo`
                            : undefined
                    }
                    onRetry={() => void handleLoadMore(true)}
                />
            </div>
        </div>
    );
}
