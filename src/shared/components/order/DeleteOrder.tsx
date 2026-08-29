"use client";

import { useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { deleteOrderCommand } from "@/modules/orders/actions";

/**
 * component UI hiển thị nút xóa đơn hàng tại trang chi tiết đơn hàng,
 * chỉ hiển thị khi User có quyền xóa đơn hàng
 *
 * @param orderId - ID của đơn hàng cần xóa
 * @returns component UI hiển thị nút xóa đơn hàng
 */
export function DeleteOrder({ orderId, version }: { orderId: number; version: number }) {
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState("");
    const router = useRouter();

    function handleDelete() {
        if (!window.confirm("Bạn có chắc chắn muốn xóa đơn hàng này không? Hành động này không thể hoàn tác.")) {
            return;
        }

        setError("");
        startTransition(async () => {
            try {
                const res = await deleteOrderCommand({ orderId, version });
                if (res.success) {
                    // Redirect back to orders list
                    router.push("/orders");
                } else {
                    setError(res.error.message);
                }
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Không thể xóa đơn hàng. Vui lòng thử lại.");
            }
        });
    }

    useEffect(() => {
        if (!error) return;
        const timer = setTimeout(() => setError(""), 5000);
        return () => clearTimeout(timer);
    }, [error]);

    return (
        <div style={{
            display: "inline-block",
            justifyItems: "center",
            width: "100%",
        }}>
            <button
                type="button"
                onClick={handleDelete}
                disabled={pending}
                style={{
                    display: "flex",
                    justifyContent: "center",
                    gap: "0.3rem",
                    padding: "1rem 1rem",
                    background: "#fff1f2",
                    color: "#be123c",
                    border: "1px solid #fecdd3",
                    borderRadius: "0.375rem",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    cursor: pending ? "not-allowed" : "pointer",
                    opacity: pending ? 0.7 : 1,
                    transition: "background 0.2s",
                }}
                onMouseOver={(e) => {
                    if (!pending) e.currentTarget.style.background = "#ffe4e6";
                }}
                onMouseOut={(e) => {
                    if (!pending) e.currentTarget.style.background = "#fff1f2";
                }}
            >
                {pending ? "Đang xóa..." : "Xóa Đơn Hàng"}
            </button>
            {error && <p style={{ color: "var(--color-danger)", fontSize: "0.7rem", marginTop: "0.25rem" }}>{error}</p>}
        </div>
    );
}
