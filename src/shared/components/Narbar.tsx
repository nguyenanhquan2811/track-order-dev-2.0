"use client";

// Loading state for menu links

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import styles from "./Navbar.module.css";
import { MenuIcon, Bell, Check } from "lucide-react";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import Loading from "@/shared/components/Loading";
import { signOut } from "next-auth/react";
import { TypeNotification, NotificationItem, OrderStatus } from '@/modules/orders/types';
import { formatDateTime } from "@/shared/utils/sla";



// menu cho dashboard
const navItems = [
    { href: "/", label: "Dashboard", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/orders", label: "Tất Cả Đơn hàng", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/orders?taskStatus=action_needed", label: "Đơn cần cập nhật", permission: PERMISSIONS.ORDER.UPDATE_INFOR },
    { href: "/orders?taskStatus=action_needed&ownByMe=own", label: "Đơn chưa Hoàn Thành", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/generateLinkTracking", label: "Tạo link tra cứu đơn hàng", permission: PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC },
    { href: "/settings/calendar", label: "Lịch hoạt động & Ngày nghỉ", permission: PERMISSIONS.SYSTEM_SETTING.VIEW_MANAGE },
    { href: "/users", label: "Người dùng", permission: PERMISSIONS.USER.VIEW_LIST },
    { href: "/roles", label: "Vai trò", permission: PERMISSIONS.ROLE.VIEW_LIST },
    { href: "/audit", label: "Audit log", permission: PERMISSIONS.AUDIT.ORDER_STATUS_HISTORY_VIEW },
];

export function Navbar({ session }: any) {
    const [loadingHref, setLoadingHref] = useState<string | null>(null);
    const pathname = usePathname();
    const menuCheckboxRef = useRef<HTMLInputElement>(null);

    // ==== Notification state ====
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isOpen, setIsOpen] = useState(false);
    const mobileDropdownRef = useRef<HTMLDivElement>(null);
    const desktopDropdownRef = useRef<HTMLDivElement>(null);


    // ========== Menu ==========
    // Tự động đóng menu trên mobile và noti khi ấn vào link(kể cả tab hiện tại).
    useEffect(() => {
        if (menuCheckboxRef.current) {
            menuCheckboxRef.current.checked = false;
        }
        if (isOpen) {
            setIsOpen(false);
        }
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

    // ==== Load notifications on mount lần đầu khi load page ==== 
    useEffect(() => {
        fetch('/api/notifications?limit=20')
            .then((res) => res.json())
            .then((data: any) => {
                const notifications: NotificationItem[] = data.data;
                setNotifications(notifications);
                setUnreadCount(notifications.filter((n: NotificationItem) => !n.isRead).length);
            })
            .catch(console.error);
    }, []);

    // ==== Listen realtime notification event ==== 
    useEffect(() => {
        // xử lý khi nhận được realtime notification mới
        const handler = (e: CustomEvent) => {
            const newItem = e.detail as NotificationItem;
            // thêm notification mới vào đầu danh sách (giữ tối đa 20)
            setNotifications((prev) => [newItem, ...prev.slice(0, 19)]);
            // tăng số lượng thông báo chưa đọc
            if (!newItem.isRead) setUnreadCount((c) => c + 1);
        };
        // lắng nghe sự kiện order_realtime_notification từ RealtimeBrokerProvider
        window.addEventListener('order_realtime_notification', handler as EventListener);
        return () => window.removeEventListener('order_realtime_notification', handler as EventListener);
    }, []);

    const handleMarkAllRead = async () => {
        await fetch('/api/notifications', { method: 'PATCH', body: JSON.stringify({ markAll: true }) });
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
    };

    const handleItemClick = async (item: NotificationItem) => {
        if (item.isRead === false) {
            setUnreadCount((c) => c - 1);
            setNotifications((prev) =>
                prev.map((n) => (n.notificationId === item.notificationId ? { ...n, isRead: true } : n))
            );
            // gọi api chuyển isRead thành true
            await fetch('/api/notifications', { method: 'PATCH', body: JSON.stringify({ notificationId: item.notificationId }) });
        }
    };

    const renderNotificationDropdown = (isMobile: boolean) => (
        <div className={`${styles.dropdownBase} ${isMobile ? styles.mobileNotificationDropdown : styles.desktopNotificationDropdown}`}>
            <div className={styles.notificationHeader}>
                <h3 className={styles.notificationTitle}>Thông báo</h3>
                {unreadCount > 0 && (
                    <button onClick={handleMarkAllRead} className={styles.markReadButton}>
                        <Check size={14} /> Đã đọc
                    </button>
                )}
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

            {/* menu */}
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

// ==== Get information notification ====
export function getInformationNotification(
    item: NotificationItem
): React.ReactNode {
    const dateTimeNotification = (item?.createdAt) ? new Date(item?.createdAt).toLocaleString("vi-VN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }) : "";
    console.log("~~~~~ check dateTimeNotification", dateTimeNotification);

    const templateNotification = (
        header: string,
        description: string
    ) => {
        return (
            <a href={`/orders/${item.orderId}?returnTo=/orders`}>
                <span style={{
                    color: "var(--color-text)",
                    fontSize: "16px",
                    fontWeight: "600",
                }}>
                    Đơn {item.orderCode} <br />
                    <span style={{ fontSize: "14px" }}>
                        {header}
                    </span>
                </span>
                <br />
                <span style={{
                    fontSize: "14px",
                    color: "var(--color-text)"
                }}>
                    {description}
                </span>
                <br />
                <span style={{
                    fontSize: "12px",
                    fontStyle: "italic",
                    color: "var(--color-muted)"
                }}>
                    ----- {dateTimeNotification} -----
                </span>
            </a>
        );
    }

    switch (item.typeNotification) {
        case TypeNotification.CREATE_ORDER:
            return (
                templateNotification(
                    `Được tạo bởi ${item.creatorName}`,
                    "Xem chi tiết đơn hàng ngay"
                )
            );
        case TypeNotification.UPDATE_ORDER_STATUS:
            if (item.toStatus === OrderStatus.NO_STOCK) {
                return (
                    templateNotification(
                        "Đơn bị thiếu hàng!",
                        "Xem chi tiết đơn hàng ngay"
                    )
                )
            }
            if (item.toStatus === OrderStatus.CANCELLED) {
                return (
                    templateNotification(
                        `Đơn hàng đã bị hủy bởi ${item.creatorName}`,
                        ""
                    )
                )
            }
            return (
                templateNotification(
                    "Đổi trạng thái vận chuyển",
                    `-> ${item.toStatus}`
                )
            );
        case TypeNotification.UPDATE_PAYMENT_STATUS:
            return (
                templateNotification(
                    "Đổi trạng thái thanh toán",
                    `-> ${item.toStatus}`
                )
            );
        case TypeNotification.UPDATE_DELIVERY_INFO:
            return (
                templateNotification(
                    "Đổi thông tin giao hàng",
                    "Xem chi tiết đơn hàng ngay"
                )
            );
        case TypeNotification.UPDATE_DELIVERY_PERSON:
            if (item.oldDeliveryPersonName === undefined
                && item.newDeliveryPersonName !== undefined) {
                return (
                    templateNotification(
                        `${item.newDeliveryPersonName} nhận đơn`,
                        ""
                    )
                );
            } else if (item.newDeliveryPersonName === undefined
                && item.oldDeliveryPersonName !== undefined) {
                return (
                    templateNotification(
                        `${item.oldDeliveryPersonName} huỷ giao `,
                        ""
                    )
                );
            }
            else if (item.newDeliveryPersonName !== item.oldDeliveryPersonName) {
                return (
                    templateNotification(
                        "Đổi người giao hàng",
                        `-> ${item.newDeliveryPersonName}`
                    )
                )
            }
            else {
                return (
                    templateNotification(
                        `Bạn không cần giao đơn này nữa`,
                        `${item.oldDeliveryPersonName} - ${item.newDeliveryPersonName}`
                    )
                )
            }

        case TypeNotification.UPDATE_ORDER_BASIC_INFO:
            return (
                templateNotification(
                    "Đổi thông tin cơ bản",
                    "Xem chi tiết đơn hàng ngay"
                )
            );
        case TypeNotification.DELETE_ORDER:
            return (
                templateNotification(
                    `Đơn hàng đã bị xóa bởi ${item.creatorName}`,
                    ""
                )
            );

        // default:
        //     return (
        //         templateNotification(
        //             "Có thay đổi",
        //             "Xem chi tiết đơn hàng"
        //         )
        //     );
    }
}
