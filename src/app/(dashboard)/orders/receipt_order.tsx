"use client"

import { updateOrderStatusAction } from "@/modules/orders/actions";
import { OrderStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface ReceiptOrderProps {
    orderId: number;
    userId?: number;
    currentStatus: OrderStatus;
}

// 
export default function ReceiptOrder({ orderId, userId, currentStatus }: ReceiptOrderProps) {

    const router = useRouter();
    const [message, setMessage] = useState<string | undefined>();

    async function handleAssignOrder() {
        try {
            const result = await (updateOrderStatusAction({
                orderId,
                toStatus: currentStatus,
                deliveryPersonId: userId,
                note: "Tài xế tự nhận đơn",
            }));
            if (result?.success) {
                setMessage(result?.message);
                // tự động nhảy đến đơn đã chọn
                router.push(`/orders/${orderId}`);
            } else {
                setMessage(result?.error);
            }
        } catch (error) {
            setMessage("Lỗi khi nhận đơn: " + error);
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
export function UnReciptOrder({ orderId, currentStatus }: ReceiptOrderProps) {
    const router = useRouter();
    const [message, setMessage] = useState<string | undefined>();

    async function handleUnassignOrder() {
        try {
            const result = await (updateOrderStatusAction({
                orderId,
                toStatus: currentStatus,
                deliveryPersonId: null,
                note: "Hủy giao hàng",
            }));
            // setMessage(undefined);
            // router.refresh();
            if (result?.success) {
                setMessage(result?.message);
                setTimeout(() => {
                    // router.push("/orders");
                    setMessage(undefined);
                    router.refresh();
                }, 4000);
            } else {
                setMessage(result?.error);
            }
        } catch (error) {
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
