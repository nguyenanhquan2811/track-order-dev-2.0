"use client";

// Loading state for menu links

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import styles from "./Navbar.module.css";
import { MenuIcon } from "lucide-react";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import Loading from "@/shared/components/Loading";
import { signOut } from "next-auth/react";



// menu cho dashboard
const navItems = [
    { href: "/", label: "Dashboard", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/orders", label: "Tất Cả Đơn hàng", permission: PERMISSIONS.ORDER.VIEW },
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
    const checkboxRef = useRef<HTMLInputElement>(null);

    // Tự động đóng menu trên mobile khi ấn vào link(kể cả tab hiện tại).
    useEffect(() => {
        if (checkboxRef.current) {
            checkboxRef.current.checked = false;
        }
    }, [pathname]);

    // Reset loading state when navigation occurs, pathnam reset khi nào, khi mà load lại page hoặc di chuyển sang page khác 
    // set loading href về null để tắt loading state khi mà load xong. nếu không set loading href về null thì sẽ bị dính loading state
    // vậy làm sao reset khi chuyển từ /orders?taskStatus=action_needed sang /orders thì vẫn còn loading state? 
    //  b1: sử dụng hash thay cho search param? 
    //  b2: set timeout     
    //  b3: reset loading href khi mà load xong.
    //  code:
    useEffect(() => {
        if (loadingHref) {
            const timer = setTimeout(() => {
                checkboxRef.current!.checked = false;
                setLoadingHref(null);
            }, 1000);
            return () => clearTimeout(timer);
        }
    }, [loadingHref]);

    return (
        <main className={styles.sidebar}>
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

            {/* Mobile menu toggle */}
            <input ref={checkboxRef} type="checkbox" id="menuToggle" className={styles.menuToggle} />
            <label htmlFor="menuToggle" className={styles.buttonMenu}>
                <MenuIcon />
            </label>

            {/* Backdrop for mobile menu */}
            <label htmlFor="menuToggle" className={styles.menuBackdrop}></label>

            {/* menu */}
            <ul className={styles.navMenu}>
                {/* thêm trạng thái loadding cho menu khi bấm vào link */}
                {navItems
                    .filter((item) => hasPermission(session?.user?.permissions, item.permission))
                    .map((item) => (
                        <Link
                            key={item.href}
                            className={`${styles.dashboardLink} ${loadingHref === item.href ? styles.loadingLink : ''}`}
                            href={item.href}
                            onClick={() => setLoadingHref(item.href)}
                            prefetch={false} // tắt prefetched để giảm tải cho server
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
                    ))
                }
                <br />
                <button
                    type="button"
                    className={styles.buttonLogout}
                    onClick={() => signOut({ callbackUrl: "/login" })}
                >
                    Đăng xuất
                </button>
            </ul>
        </main>
    );
}