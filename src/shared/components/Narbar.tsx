"use client";

// Loading state for menu links

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import styles from "./Navbar.module.css";
import { MenuIcon, Bell } from "lucide-react";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import Loading from "@/shared/components/Loading";
import { signOut } from "next-auth/react";
import type { Session } from "next-auth";
import { NotificationItem } from '@/modules/orders/types';
import { getInformationNotification } from '@/modules/realtime/context/notificationHelpers'


// menu cho dashboard
const navItems = [
    { href: "/", label: "Dashboard", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/orders", label: "Tất Cả Đơn hàng", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/orders?taskStatus=action_needed", label: "Đơn cần cập nhật", permission: PERMISSIONS.ORDER.UPDATE_INFOR },
    { href: "/orders?taskStatus=action_needed&ownByMe=own", label: "Đơn chưa Hoàn Thành", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/generateLinkTracking", label: "Tạo link tra cứu đơn hàng", permission: PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC },
    { href: "/settings/calendar", label: "Lịch hoạt động & Ngày nghỉ", permission: PERMISSIONS.SYSTEM_SETTING.VIEW_MANAGE },
    { href: "/settings/notifications", label: "Cài đặt thông báo", permission: PERMISSIONS.SYSTEM_SETTING.VIEW_MANAGE },
    { href: "/users", label: "Người dùng", permission: PERMISSIONS.USER.VIEW_LIST },
    { href: "/roles", label: "Vai trò", permission: PERMISSIONS.ROLE.VIEW_LIST },
    { href: "/audit", label: "Audit log", permission: PERMISSIONS.AUDIT.ORDER_STATUS_HISTORY_VIEW },
];

interface NotificationResponse {
    data?: NotificationItem[];
    totalUnread?: number;
}

export function Navbar({ session }: { session: Session | null }) {
    const [loadingHref, setLoadingHref] = useState<string | null>(null);
    const pathname = usePathname();
    const menuCheckboxRef = useRef<HTMLInputElement>(null);

    // ==== Notification state ====
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isOpen, setIsOpen] = useState(false);
    const mobileDropdownRef = useRef<HTMLDivElement>(null);
    const desktopDropdownRef = useRef<HTMLDivElement>(null);
    const knownNotificationIds = useRef(new Set<number>());


    // ========== Menu ==========
    // Tự động đóng menu trên mobile và noti khi ấn vào link(kể cả tab hiện tại).
    useEffect(() => {
        if (menuCheckboxRef.current) {
            menuCheckboxRef.current.checked = false;
        }
        const timer = setTimeout(() => setIsOpen(false), 0);
        return () => clearTimeout(timer);
    }, [pathname]);

    // Reset loading state when navigation occurs
    useEffect(() => {
        if (loadingHref) {
            const timer = setTimeout(() => {
                if (menuCheckboxRef.current) {
                    menuCheckboxRef.current.checked = false;
                }
                setLoadingHref(null);
            }, 1000);
            return () => clearTimeout(timer);
        }
    }, [loadingHref]);

    // ==== Load notifications + totalUnread on mount ====
    useEffect(() => {
        fetch('/api/notifications?limit=20')
            .then(async (res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then((data: NotificationResponse) => {
                const list: NotificationItem[] = data.data || [];
                knownNotificationIds.current = new Set(list.map(item => item.notificationId));
                setNotifications(list);
                // FIX UX: dùng totalUnread từ DB thay vì đếm từ danh sách đã load
                setUnreadCount(typeof data.totalUnread === 'number' ? data.totalUnread : list.filter((n) => !n.isRead).length);
            })
            .catch(console.error);
    }, []);

    // ==== Sync unread badge khi trang notification đánh dấu đã đọc ====
    useEffect(() => {
        const handler = (e: CustomEvent) => {
            const { type, notificationId } = e.detail as { type: 'single' | 'all'; notificationId?: number };
            if (type === 'all') {
                setUnreadCount(0);
                setNotifications(prev => prev.map(n => ({ ...n, isRead: true }))); // set read cho tat cả thông báo
            } else if (type === 'single' && notificationId) {
                setNotifications(prev =>
                    prev.map(n => n.notificationId === notificationId ? { ...n, isRead: true } : n)
                );
                setUnreadCount(prev => Math.max(0, prev - 1)); // giảm số thông báo chưa đọc
            }
        };
        window.addEventListener('notification_read_sync', handler as EventListener);
        return () => window.removeEventListener('notification_read_sync', handler as EventListener);
    }, []);

    // ==== Listen realtime notification event ==== 
    useEffect(() => {
        const handler = (e: CustomEvent) => {
            const newItem = e.detail as NotificationItem;
            if (knownNotificationIds.current.has(newItem.notificationId)) return;

            knownNotificationIds.current.add(newItem.notificationId);
            setNotifications((prev) => [newItem, ...prev.slice(0, 19)]);
            if (!newItem.isRead) setUnreadCount((c) => c + 1);
        };
        window.addEventListener('order_realtime_notification', handler as EventListener);
        return () => window.removeEventListener('order_realtime_notification', handler as EventListener);
    }, []);

    // Đánh dấu thông báo là đã đọc trên db khi user click vào
    const handleItemClick = async (item: NotificationItem) => {
        if (item.isRead === false) {
            try {
                const res = await fetch('/api/notifications', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ notificationId: item.notificationId })
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);

                // Chỉ cập nhật state qua listener notification_read_sync để tránh
                // Navbar tự giảm unreadCount hai lần.
                window.dispatchEvent(new CustomEvent('notification_read_sync', {
                    detail: { type: 'single', notificationId: item.notificationId }
                }));
            } catch (err) {
                console.error('Lỗi khi đánh dấu đã đọc:', err);
            }
        }
    };

    const renderNotificationDropdown = (isMobile: boolean) => (
        <div className={`${styles.dropdownBase} ${isMobile ? styles.mobileNotificationDropdown : styles.desktopNotificationDropdown}`}>
            <div className={styles.notificationHeader}>
                <h3 className={styles.notificationTitle}>Thông báo</h3>
                {/* Link xem tất cả thông báo */}
                <Link
                    href="/notifications"
                    className={styles.markReadButton}
                    onClick={() => setIsOpen(false)}
                    prefetch={false}
                >
                    Xem tất cả
                </Link>
            </div>
            <div className={styles.notificationList}>
                {notifications.length === 0 ? (
                    <div className={styles.emptyNotification}>Không có thông báo mới</div>
                ) : (
                    notifications.map((item) => (
                        <div
                            key={item.notificationId}
                            onClick={() => handleItemClick(item)}
                            className={`${styles.notificationItem} ${item.isRead ? styles.notificationItemRead : styles.notificationItemUnread}`}
                        >
                            {getInformationNotification(item)}
                        </div>
                    ))
                )}
            </div>
            {/* phủ sau noti để khi ấn vào sẽ thoát noti */}
            <div className={styles.notiBackdrop} onClick={() => setIsOpen(false)}>
            </div>
        </div>
    );

    return (
        <main className={styles.sidebar}>
            {/* header */}
            <div className={styles.dashboard}>
                {/* brand dashboard */}
                <div className={styles.brand}>
                    <p className={styles.brandEyebrow}>Thuận Phúc</p>
                    <h1 className={styles.brandTitle}>Track Order</h1>
                </div>

                {/* header dashboard */}
                <header className={styles.dashboardHeader}>
                    <div>
                        <p className={styles.dashboardHeaderEyebrow}>Xin chào</p>
                        <p className={styles.dashboardHeaderName}>{session?.user?.name ?? "User"}</p>
                        <p className={styles.dashboardHeaderMeta}>
                            {session?.user?.roleSlug ?? "unknown"} · {session?.user?.phone ?? ""}
                        </p>
                    </div>
                </header>
            </div>

            {/* checkbox for menu */}
            <input ref={menuCheckboxRef}
                type="checkbox" id="menuToggle"
                className={styles.menuToggle} />

            {/* mobile actions */}
            <div className={styles.mobileActions}>
                {/* notification bell */}
                <div className={styles.mobileNotificationWrapper} ref={mobileDropdownRef}>
                    <button
                        className={styles.buttonNotification}
                        onClick={() => {
                            // ẩn menu khi mở noti
                            if (menuCheckboxRef.current) {
                                menuCheckboxRef.current.checked = false;
                            }
                            setIsOpen(!isOpen);
                        }}
                        aria-label="Toggle notifications"
                    >
                        <Bell size={24} color="var(--color-text)" />
                        {unreadCount > 0 && (
                            <span className={styles.unreadBadge}>
                                {unreadCount > 9 ? '9+' : unreadCount}
                            </span>
                        )}
                    </button>
                </div>
                {isOpen && renderNotificationDropdown(true)}

                {/* menu icon */}
                <label
                    htmlFor="menuToggle"
                    // ẩn noti khi click menu icon
                    onClick={() => setIsOpen(false)}
                    className={styles.buttonMenu}>
                    <MenuIcon />
                </label>
            </div>

            {/* Backdrop for mobile menu */}
            <label
                htmlFor="menuToggle"
                className={styles.menuBackdrop}
            >
            </label>

            {/* ===== menu ===== */}
            <ul className={styles.navMenu}>
                {/* desktop notification */}
                <div className={styles.desktopNotificationWrapper} ref={desktopDropdownRef}>
                    <button
                        className={`${styles.dashboardLink} ${styles.notificationTrigger}`}
                        onClick={() => setIsOpen(!isOpen)}
                    >
                        <div className={styles.notificationTriggerContent}>
                            <div className={styles.notificationTriggerIcon}>
                                <Bell size={26} color="var(--color-text)" />
                                {unreadCount > 0 && (
                                    <span className={styles.unreadBadgeDesktop}>
                                        {unreadCount > 9 ? '9+' : unreadCount}
                                    </span>
                                )}
                            </div>
                            <span>Thông báo</span>
                        </div>
                    </button>
                </div>
                {/* render notification dropdown if open */}
                {isOpen && renderNotificationDropdown(false)}


                {/* menu items */}
                {navItems
                    .filter((item) => hasPermission(session?.user?.permissions, item.permission))
                    .map((item) => {
                        // nếu user có quyền update_infor thì bỏ qua link /orders/task/action_needed&ownByMe=own
                        if (hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.UPDATE_INFOR) &&
                            item.href === "/orders?taskStatus=action_needed&ownByMe=own") {
                            return null;
                        }

                        return (
                            <Link
                                key={item.href}
                                className={`${styles.dashboardLink} ${loadingHref === item.href ? styles.loadingLink : ''}`}
                                href={item.href}
                                onClick={() => setLoadingHref(item.href)}
                                prefetch={false}
                            >
                                {loadingHref === item.href ? (
                                    <div className={styles.loaddingContainer}>
                                        <Loading />
                                        {item.label}
                                    </div>
                                ) : (
                                    item.label
                                )}
                            </Link>
                        )
                    })
                }

                {/* button logout */}
                <div style={{
                    display: "flex",
                    justifyContent: "center",
                    marginTop: "auto",
                    paddingTop: "1rem"
                }}>
                    <button
                        type="button"
                        className={styles.buttonLogout}
                        onClick={() => signOut({ callbackUrl: "/login" })}
                    >
                        Đăng xuất
                    </button>
                </div>
            </ul>
        </main>
    );
}
