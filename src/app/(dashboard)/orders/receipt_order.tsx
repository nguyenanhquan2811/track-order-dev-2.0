"use client"

import { assignDriverCommand } from "@/modules/orders/actions";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface ReceiptOrderProps {
    orderId: number;
    userId?: number;
    version: number;
}

// 
export default function ReceiptOrder({ orderId, userId, version }: ReceiptOrderProps) {

    const router = useRouter();
    const [message, setMessage] = useState<string | undefined>();

    async function handleAssignOrder() {
        try {
            const result = await assignDriverCommand({
                orderId,
                driverIdOrNull: userId,
                version,
                note: "Tài xế tự nhận đơn",
            });
            if (result?.success) {
                setMessage("Đã nhận giao hàng");
                // tự động nhảy đến đơn đã chọn
                router.push(`/orders/${orderId}`);
            }
        } catch (error: unknown) {
            setMessage("Lỗi khi nhận đơn: " + (error instanceof Error ? error.message : "Không rõ nguyên nhân"));
        }

    };

    return (
        <div >
            {message && <p style={{
                backgroundColor: "var(--color-primary)",
                color: "yellow",
                borderRadius: "var(--radius-md)",
                padding: "10px",
                position: "fixed",
                top: "10%",
                left: "50%",
                transform: "translate(-50%, -50%)",
                zIndex: 9999
            }}>{message}</p>}

            <button
                onClick={() => handleAssignOrder()}
                style={{
                    color: "white",
                    backgroundColor: "var(--color-primary)",
                    padding: "5px 3px",
                    borderRadius: "0.375rem",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.8rem"
                }}>
                Nhận giao hàng
            </button>
        </div>
    );
}


// 
export function UnReciptOrder({ orderId, version }: ReceiptOrderProps) {
    const router = useRouter();
    const [message, setMessage] = useState<string | undefined>();

    async function handleUnassignOrder() {
        try {
            const result = await assignDriverCommand({
                orderId,
                driverIdOrNull: null,
                version,
                note: "Hủy giao hàng",
            });
            // setMessage(undefined);
            // router.refresh();
            if (result?.success) {
                setMessage("Đã hủy nhận giao hàng");
                setTimeout(() => {
                    // router.push("/orders");
                    setMessage(undefined);
                    router.refresh();
                }, 4000);
            }
        } catch {
            setMessage("Lỗi khi hủy nhận đơn");
        }
    };

    return (
        <div>
            {/* hiển thị thông báo hủy nhận đơn */}
            {message && <p style={{
                backgroundColor: "var(--color-danger)",
                color: "var(--color-surface)",
                borderRadius: "var(--radius-md)",
                padding: "10px",
                position: "fixed",
                top: "10%",
                left: "50%",
                transform: "translate(-50%, -50%)",
                zIndex: 9999
            }}>{message}</p>}

            {/* nút hủy nhận đơn */}
            <button
                onClick={() => handleUnassignOrder()}
                style={{
                    color: "white",
                    backgroundColor: "var(--color-danger)",
                    padding: "1px",
                    borderRadius: "0.375rem",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.85rem"
                }}>
                Hủy giao hàng</button>
        </div>
    );
}
