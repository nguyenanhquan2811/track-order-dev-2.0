"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteOrderCommand } from "@/modules/orders/actions";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { useLoading, useLoadingScope } from "@/shared/context/LoadingContext";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";

/**
 * component UI hiển thị nút xóa đơn hàng tại trang chi tiết đơn hàng,
 * chỉ hiển thị khi User có quyền xóa đơn hàng
 *
 * @param orderId - ID của đơn hàng cần xóa
 * @returns component UI hiển thị nút xóa đơn hàng
 */
export function DeleteOrder({ orderId, version }: { orderId: number; version: number }) {
    const [pending, startTransition] = useTransition();
    useLoadingScope(pending, "Đang xóa đơn…");
    const { startNavigation } = useLoading();
    const { feedback, setError, clearFeedback } = useFeedback();
    const [showConfirm, setShowConfirm] = useState(false);
    const router = useRouter();

    function handleConfirmDelete() {
        clearFeedback();
        startTransition(async () => {
            try {
                const res = await deleteOrderCommand({ orderId, version });
                if (res.success) {
                    setShowConfirm(false);
                    // Redirect back to orders list
                    startNavigation();
                    router.push("/orders");
                } else {
                    setError(res.error.message);
                    setShowConfirm(false);
                }
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Không thể xóa đơn hàng. Vui lòng thử lại.");
                setShowConfirm(false);
            }
        });
    }

    return (
        <div style={{
            display: "inline-block",
            justifyItems: "center",
            width: "100%",
        }}>
            <button
                type="button"
                onClick={() => setShowConfirm(true)}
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
            <ActionFeedback value={feedback} onClose={clearFeedback} />

            {showConfirm && (
                <ConfirmDialog
                    isOpen={showConfirm}
                    title="Xác nhận xóa đơn hàng"
                    description="Bạn có chắc chắn muốn xóa đơn hàng này không? Hành động này không thể hoàn tác."
                    variant="danger"
                    confirmText={pending ? "Đang xóa..." : "Xóa đơn hàng"}
                    cancelText="Hủy"
                    isSubmitting={pending}
                    onConfirm={handleConfirmDelete}
                    onCancel={() => setShowConfirm(false)}
                />
            )}
        </div>
    );
}
