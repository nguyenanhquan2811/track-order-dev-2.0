"use client";

// Loading state for menu links

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { LogoutButton } from "./LogoutButton";
import style from "./Navbar.module.css";
import { MenuIcon } from "lucide-react";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
// import { getSession } from "next-auth/react";


// menu cho dashboard
const navItems = [
    { href: "/orders", label: "Tất Cả Đơn hàng", permission: PERMISSIONS.ORDER.VIEW },
    { href: "/orders?taskStatus=action_needed", label: "Đơn Cần Hoàn Thành", permission: PERMISSIONS.ORDER.VIEW },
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

    // Tự động đóng menu trên mobile khi chuyển trang
    useEffect(() => {
        if (checkboxRef.current) {
            checkboxRef.current.checked = false;
        }
    }, [pathname]);

    // Reset loading state when navigation occurs
    useEffect(() => {
        setLoadingHref(null);
    }, [pathname]);

    return (
        <main className={style.sidebar}>
            <div className={style.dashboard}>
                {/* brand dashboard */}
                <div className={style.brand}>
                    <p className={style.brandEyebrow}>Thuận Phúc</p>
                    <h1 className={style.brandTitle}>Track Order</h1>
                </div>

                {/* header dashboard */}
                <header className={style.dashboardHeader}>
                    <div>
                        <p className={style.dashboardHeaderEyebrow}>Xin chào</p>
                        <p className={style.dashboardHeaderName}>{session?.user?.name ?? "User"}</p>
                        <p className={style.dashboardHeaderMeta}>
                            {session?.user?.roleSlug ?? "unknown"} · {session?.user?.phone ?? ""}
                        </p>
                    </div>
                </header>
            </div>

            {/* Mobile menu toggle */}
            <input ref={checkboxRef} type="checkbox" id="menuToggle" className={style.menuToggle} />
            <label htmlFor="menuToggle" className={style.buttonMenu}>
                <MenuIcon />
            </label>

            {/* menu */}
            <ul className={style.navMenu}>
                <Link className={style.dashboardLink} href="/">
                    Dashboard
                </Link>

                {/* thêm trạng thái loadding cho menu khi bấm vào link */}
                {navItems
                    .filter((item) => hasPermission(session?.user?.permissions, item.permission))
                    .map((item) => (
                        <Link
                            key={item.href}
                            className={`${style.dashboardLink} ${loadingHref === item.href ? style.loadingLink : ''}`}
                            href={item.href}
                            onClick={() => setLoadingHref(item.href)}
                        >
                            {loadingHref === item.href ? (
                                <svg className={style.spinner} viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg">
                                    <circle className={style.path} cx="25" cy="25" r="20" fill="none" strokeWidth="5" />
                                </svg>
                            ) : (
                                item.label
                            )}
                        </Link>
                    ))
                }
                <br />
                <LogoutButton />
            </ul>
        </main>
    );
}