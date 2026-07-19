"use client";
import { useEffect } from "react";
import { signOut } from "next-auth/react";

const POLL_INTERVAL = 5 * 1000 * 60; // 5 minutes mới call api 1 lần


// dùng để check trạng thái hoạt động của user
// sau mỗi 5 phút call api /api/check-active
// nếu user bị khóa thì redirect về trang login
export function ActiveStatusChecker() {
    useEffect(() => {
        const interval = setInterval(async () => {
            try {
                const res = await fetch("/api/check-active", { cache: "no-store" });
                if (!res.ok) return; // bỏ qua lỗi network
                const data = await res.json();
                if (!data.active) {
                    // signOut() xóa session cookie đúng cách, tránh redirect loop
                    await signOut({ callbackUrl: "/login?error=account_deactivated" });
                }
            } catch {
                // im lặng, tránh spam lỗi khi mất mạng tạm thời
            }
        }, POLL_INTERVAL);

        return () => clearInterval(interval);
    }, []); // dependency rỗng: router không cần thiết

    return null;
}