"use client";

import { useEffect, useRef } from "react";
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
    const pathname = usePathname();
    const checkboxRef = useRef<HTMLInputElement>(null);

    // Tự động đóng menu trên mobile khi chuyển trang
    useEffect(() => {
        if (checkboxRef.current) {
            checkboxRef.current.checked = false;
        }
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
                {navItems
                    .filter((item) => hasPermission(session?.user?.permissions, item.permission))
                    .map((item) => (
                        <Link key={item.href} className={style.dashboardLink} href={item.href}>
                            {item.label}
                        </Link>
                    ))
                }
                <br />
                <LogoutButton />
            </ul>
        </main>
    );
}