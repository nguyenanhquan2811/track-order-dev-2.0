"use client";

// Loading state for menu links

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import styles from "./Navbar.module.css";
import { MenuIcon, Bell, ChevronDown } from "lucide-react";
import { signOut } from "next-auth/react";
import type { Session } from "next-auth";
import type { NotificationItem } from '@/modules/orders/types';
import { getInformationNotification } from '@/modules/realtime/context/notificationHelpers'
import { useNotifications } from "@/shared/context/NotificationContext";
import { preparePushForLogout } from "@/modules/notifications/push/client";
import { useDirtyFormsContext } from "@/shared/context/DirtyFormsContext";
import { useLoading, useLoadingScope } from "@/shared/context/LoadingContext";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";

interface NavItem {
    href: string;
    label: string;
}

// 1. Menu chính
const primaryNavItems: NavItem[] = [
    { href: "/", label: "Dashboard" },
    { href: "/orders", label: "Danh sách đơn hàng" },
    { href: "/complaints", label: "Khiếu nại" },
    // { href: "/orders?taskStatus=action_needed", label: "Đơn cần cập nhật" },
    // { href: "/orders?taskStatus=action_needed&ownByMe=own", label: "Đơn chưa Hoàn Thành" },
    { href: "/generateLinkTracking", label: "Tạo link tra cứu đơn hàng" },
    { href: "/payments/review", label: "Đối soát thanh toán" },
    { href: "/audit", label: "Lịch sử" },
    { href: "/help", label: "Hướng dẫn sử dụng" },
];

// 2. Menu Cài đặt (Hiển thị submenu nếu > 1 quyền, hoặc hiển thị trực tiếp nếu chỉ có 1 quyền)
const settingsNavItems: NavItem[] = [
    { href: "/settings/calendar", label: "Lịch hoạt động & Ngày nghỉ" },
    { href: "/settings/storage", label: "Dung lượng dữ liệu" },
    { href: "/settings/vehicles", label: "Phương tiện vận chuyển" },
    { href: "/settings/payments", label: "Cấu hình thanh toán" },
    { href: "/settings/notifications", label: "Cài đặt thông báo" },
    { href: "/settings/notifications/manage", label: "Quản lý thông báo" },
    { href: "/users", label: "Người dùng" },
    { href: "/roles", label: "Vai trò" },
];


/**
 * Render danh sách menu mà user được phép truy cập dựa vào allowedHrefs
 * @param session Session hiện tại của user
 * @param allowedHrefs Danh sách các URL mà user được phép truy cập
 * @returns Navbar component
 */
export function Navbar(
    {
        session,
        allowedHrefs,
        pendingComplaintCount = 0,
    }: {
        session: Session | null;
        allowedHrefs: readonly string[];
        pendingComplaintCount?: number;
    }
) {
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const menuCheckboxRef = useRef<HTMLInputElement>(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [pendingNavHref, setPendingNavHref] = useState<string | null>(null);
    const dirtyForms = useDirtyFormsContext();
    const { startNavigation } = useLoading();

    const { state: { items: notifications, unreadCount }, markRead } = useNotifications();
    const [isOpen, setIsOpen] = useState(false);
    const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    useLoadingScope(isLoggingOut, "Đang đăng xuất…");
    const [logoutError, setLogoutError] = useState(false);
    const mobileDropdownRef = useRef<HTMLDivElement>(null);
    const desktopDropdownRef = useRef<HTMLDivElement>(null);

    // Lọc danh sách menu Cài đặt theo quyền của user
    const isNavItemAllowed = (item: NavItem) => allowedHrefs.includes(item.href);
    const allowedSettingsItems = settingsNavItems.filter(isNavItemAllowed);

    // Kiểm tra menu item hiện tại có đang active không
    const isItemActive = (href: string) => {
        const [itemPath, itemQuery] = href.split("?");
        const itemParams = new URLSearchParams(itemQuery || "");

        // 1. Dashboard (root)
        if (itemPath === "/") {
            return pathname === "/";
        }

        // 2. Orders routes (phân biệt Danh sách đơn hàng, Đơn cần cập nhật, Đơn chưa Hoàn Thành)
        if (itemPath === "/orders") {
            if (!pathname.startsWith("/orders")) return false;

            const currentTaskStatus = searchParams.get("taskStatus");
            const currentOwnByMe = searchParams.get("ownByMe");

            // Link: Đơn chưa Hoàn Thành (/orders?taskStatus=action_needed&ownByMe=own)
            if (itemParams.get("taskStatus") === "action_needed" && itemParams.get("ownByMe") === "own") {
                return pathname === "/orders" && currentTaskStatus === "action_needed" && currentOwnByMe === "own";
            }

            // Link: Đơn cần cập nhật (/orders?taskStatus=action_needed)
            if (itemParams.get("taskStatus") === "action_needed") {
                return pathname === "/orders" && currentTaskStatus === "action_needed" && currentOwnByMe !== "own";
            }

            // Link: Danh sách đơn hàng (/orders) hoặc các trang con (/orders/[id], /orders/create)
            if (!itemQuery) {
                if (pathname === "/orders") {
                    return currentTaskStatus !== "action_needed";
                }
                return true;
            }

            return false;
        }

        // 3. Settings notifications vs Manage notifications
        if (itemPath === "/settings/notifications") {
            return pathname === "/settings/notifications";
        }

        if (itemPath === "/settings/notifications/manage") {
            return pathname === "/settings/notifications/manage" || pathname.startsWith("/settings/notifications/manage/");
        }

        // 4. Các menu khác có query params nếu có
        if (itemQuery) {
            if (pathname !== itemPath) return false;
            for (const [key, value] of itemParams.entries()) {
                if (searchParams.get(key) !== value) {
                    return false;
                }
            }
            return true;
        }

        // 5. Mặc định: đúng đường dẫn hoặc là đường dẫn con
        return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
    };

    const isAnySettingActive = allowedSettingsItems.some((item) => isItemActive(item.href));
    const [prevPath, setPrevPath] = useState(pathname);
    const [isSettingsOpen, setIsSettingsOpen] = useState(isAnySettingActive);

    // Cập nhật trạng thái mở submenu Cài đặt khi chuyển trang
    if (prevPath !== pathname) {
        setPrevPath(pathname);
        setIsSettingsOpen(isAnySettingActive);
    }

    // ========== Menu ==========
    // Tự động đóng menu trên mobile và noti khi ấn vào link(kể cả tab hiện tại).
    useEffect(() => {
        if (menuCheckboxRef.current) {
            menuCheckboxRef.current.checked = false;
        }
        const timer = setTimeout(() => {
            setIsMenuOpen(false);
            setIsOpen(false);
        }, 0);
        return () => clearTimeout(timer);
    }, [pathname, searchParams]);

    // Khóa cuộn nền khi mở menu mobile và hỗ trợ đóng bằng phím Esc (N01).
    useEffect(() => {
        if (!isMenuOpen && !isOpen) return;
        const previousOverflow = isMenuOpen ? document.body.style.overflow : "";
        if (isMenuOpen) {
            document.body.style.overflow = "hidden";
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                if (menuCheckboxRef.current) menuCheckboxRef.current.checked = false;
                setIsMenuOpen(false);
                setIsOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            if (isMenuOpen) {
                document.body.style.overflow = previousOverflow;
            }
        };
    }, [isMenuOpen, isOpen]);

    const closeMobileMenu = () => {
        if (menuCheckboxRef.current) {
            menuCheckboxRef.current.checked = false;
        }
        setIsMenuOpen(false);
    };

    // Render từng item menu link
    const renderNavLink = (item: NavItem, isSubLink = false) => {
        // nếu user có quyền update_infor thì bỏ qua link /orders?taskStatus=action_needed&ownByMe=own
        const isActive = isItemActive(item.href);

        return (
            <Link
                key={item.href}
                className={`${styles.dashboardLink} ${isSubLink ? styles.subLink : ''} ${isActive ? styles.activeLink : ''}`}
                href={item.href}
                onClick={(event) => {
                    if (dirtyForms?.isAnyDirty) {
                        event.preventDefault();
                        closeMobileMenu();
                        setPendingNavHref(item.href);
                        return;
                    }
                    closeMobileMenu();
                }}
                prefetch={false}
            >
                <span>{item.label}</span>
                {item.href === "/complaints" && pendingComplaintCount > 0 && (
                    <span
                        aria-label={`${pendingComplaintCount} phiếu khiếu nại cần xử lý`}
                        style={{
                            marginLeft: 6,
                            padding: "1px 6px",
                            borderRadius: 999,
                            background: "#dc2626",
                            color: "#fff",
                            fontSize: "0.72rem",
                            fontWeight: 700,
                            lineHeight: 1.4,
                        }}
                    >
                        {pendingComplaintCount}
                    </span>
                )}
            </Link>
        );
    };

    // Đánh dấu thông báo là đã đọc trên db khi user click vào
    const handleItemClick = async (item: NotificationItem) => {
        if (item.isRead === false) {
            try {
                await markRead(item.notificationId);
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
                    notifications.slice(0, 20).map((item) => (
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

    const handleLogout = async () => {
        if (isLoggingOut) return;
        setIsLoggingOut(true);
        setLogoutError(false);
        try {
            await preparePushForLogout();
        } catch (error) {
            console.warn("Không thể hoàn tất cleanup Web Push khi đăng xuất", error);
        }
        try {
            await signOut({ callbackUrl: "/login" });
        } catch (error) {
            console.warn("Không thể đăng xuất", error);
            setLogoutError(true);
            setIsLoggingOut(false);
        }
    };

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
                        <p className={styles.dashboardHeaderName}>{session?.user?.name ?? "Người dùng"}</p>
                        <p className={styles.dashboardHeaderMeta}>
                            {session?.user?.roleSlug ?? "unknown"} · {session?.user?.phone ?? ""}
                        </p>
                    </div>
                </header>
            </div>

            {/* checkbox for menu */}
            <input ref={menuCheckboxRef}
                type="checkbox" id="menuToggle"
                checked={isMenuOpen}
                onChange={(event) => setIsMenuOpen(event.target.checked)}
                className={styles.menuToggle} />

            {/* mobile actions */}
            <div className={styles.mobileActions}>
                {/* notification bell */}
                <div className={styles.mobileNotificationWrapper} ref={mobileDropdownRef}>
                    <button
                        type="button"
                        className={styles.buttonNotification}
                        onClick={() => {
                            // ẩn menu khi mở noti
                            closeMobileMenu();
                            setIsOpen(!isOpen);
                        }}
                        aria-label="Bật hoặc tắt thông báo"
                        aria-expanded={isOpen}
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
                <button
                    type="button"
                    aria-label={isMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
                    aria-expanded={isMenuOpen}
                    onClick={() => {
                        setIsOpen(false);
                        const next = !isMenuOpen;
                        if (menuCheckboxRef.current) menuCheckboxRef.current.checked = next;
                        setIsMenuOpen(next);
                    }}
                    className={styles.buttonMenu}
                >
                    <MenuIcon />
                </button>
            </div>

            {/* Backdrop for mobile menu */}
            <div
                aria-hidden="true"
                onClick={closeMobileMenu}
                className={styles.menuBackdrop}
            />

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


                {/* 1. Menu chính */}
                {primaryNavItems
                    .filter(isNavItemAllowed)
                    .map((item) => renderNavLink(item))}

                {/* 2. Menu Cài đặt: nếu chỉ có 1 quyền -> hiển thị trực tiếp item; nếu > 1 quyền -> hiển thị submenu Cài đặt */}
                {allowedSettingsItems.length === 1 && renderNavLink(allowedSettingsItems[0])}

                {allowedSettingsItems.length > 1 && (
                    <li className={styles.submenuWrapper}>
                        <button
                            type="button"
                            className={`${styles.dashboardLink} ${styles.submenuTrigger} ${isAnySettingActive && !isSettingsOpen ? styles.submenuTriggerActive : ''}`}
                            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
                            aria-expanded={isSettingsOpen}
                        >
                            <span>Cài đặt</span>
                            <ChevronDown
                                size={16}
                                className={`${styles.submenuChevron} ${isSettingsOpen ? styles.submenuChevronOpen : ''}`}
                            />
                        </button>

                        {isSettingsOpen && (
                            <div className={styles.submenuList}>
                                {allowedSettingsItems.map((item) => renderNavLink(item, true))}
                            </div>
                        )}
                    </li>
                )}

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
                        onClick={() => {
                            setLogoutError(false);
                            setIsLogoutConfirmOpen(true);
                        }}
                        disabled={isLoggingOut}
                    >
                        {isLoggingOut ? "Đang đăng xuất..." : "Đăng xuất"}
                    </button>
                </div>
            </ul>
            {isLogoutConfirmOpen && (
                <ConfirmDialog
                    title="Đăng xuất?"
                    description={logoutError
                        ? "Không thể đăng xuất. Vui lòng thử lại."
                        : "Bạn có muốn đăng xuất khỏi tài khoản này không?"}
                    confirmText={isLoggingOut ? "Đang đăng xuất..." : "Đăng xuất"}
                    isSubmitting={isLoggingOut}
                    onCancel={() => setIsLogoutConfirmOpen(false)}
                    onConfirm={handleLogout}
                />
            )}
            {pendingNavHref && (
                <ConfirmDialog
                    isOpen
                    variant="warning"
                    title="Bỏ thay đổi?"
                    description="Dữ liệu vừa sửa chưa được lưu. Bạn có muốn rời khỏi trang này không?"
                    confirmText="Bỏ thay đổi"
                    cancelText="Ở lại"
                    onCancel={() => setPendingNavHref(null)}
                    onConfirm={() => {
                        const target = pendingNavHref;
                        setPendingNavHref(null);
                        startNavigation();
                        router.push(target);
                    }}
                />
            )}
        </main>
    );
}
