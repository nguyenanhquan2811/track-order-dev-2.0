"use client"
import { updateOrderStatusAction } from "@/modules/orders/actions";
import { OrderStatus } from "@prisma/client";
import { useRouter } from "next/navigation";

interface ReceiptOrderProps {
    orderId: number;
    userId: number;
    currentStatus: OrderStatus;
}

export default function ReceiptOrder({ orderId, userId, currentStatus }: ReceiptOrderProps) {

    const router = useRouter();

    async function handleAssignOrder() {
        try {
            const result = await (updateOrderStatusAction({
                orderId,
                toStatus: currentStatus,
                deliveryPersonId: userId,
                note: "Tài xế tự nhận đơn",
            }));
            if (result?.success) {
                alert(result?.message);
                // tự động nhảy đến đơn đã chọn
                router.push(`/orders/${orderId}`);
            } else {
                alert(result?.error);
            }
        } catch (error) {
            console.error("Lỗi khi nhận đơn:", error);
        }

    };

    return (
        <div>
            <button
                onClick={() => handleAssignOrder()}
                style={{
                    color: "white",
                    backgroundColor: "var(--color-primary)",
                    padding: "0.75rem 0.75rem",
                    borderRadius: "0.375rem",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.85rem"
                }}>
                Nhận giao hàng
            </button>
        </div>
    );
}

export function UnReciptOrder({ orderId, userId, currentStatus }: ReceiptOrderProps) {
    const router = useRouter();

    async function handleUnassignOrder() {
        try {
            const result = await (updateOrderStatusAction({
                orderId,
                toStatus: currentStatus,
                deliveryPersonId: null,
                note: "Hủy giao hàng",
            }));
            if (result?.success) {
                alert(result?.message);
                // tự động nhảy đến đơn đã chọn
                // router.push(`/orders`);
            } else {
                alert(result?.error);
            }
        } catch (error) {
            console.error("Lỗi khi hủy nhận đơn:", error);
        }

    };

    return (
        <div>
            <button
                onClick={() => handleUnassignOrder()}
                style={{
                    color: "white",
                    backgroundColor: "var(--color-danger)",
                    padding: "0.75rem 0.75rem",
                    borderRadius: "0.375rem",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.85rem"
                }}>
                Hủy giao hàng</button>
        </div>
    );
}
