// app/orders/[id]/components/OrderSlaCard.tsx
import { OrderStatus } from "@prisma/client";
import { CheckCircle, Clock, AlertTriangle, Ban } from "lucide-react";
import { formatDateTime } from "@/shared/utils/data";
import styles from "@/shared/components/order/detail.module.css";

type Props = {
    slaDeadline: Date;
    orderStatus: OrderStatus;
};

function getSlaIndicator(deadline: Date, status: OrderStatus) {
    const isCompleted = ["DELIVERED", "SELF_PICKUP", "CANCELLED"].includes(status);

    if (isCompleted) {
        return {
            text: "Đã hoàn thành bàn giao",
            color: "#16a34a",
            icon: CheckCircle,
        };
    }

    const now = new Date();
    const diff = deadline.getTime() - now.getTime();

    if (diff < 0) {
        return {
            text: "Đã trễ hạn SLA",
            color: "#dc2626",
            icon: Ban,
        };
    }

    if (diff < 1 * 60 * 60 * 1000) {
        return {
            text: "Sắp trễ hạn (Còn dưới 1 giờ)",
            color: "#ea580c",
            icon: AlertTriangle,
        };
    }

    return {
        text: "Đang trong khung giờ cho phép",
        color: "#2563eb",
        icon: Clock,
    };
}

export default function OrderSlaCard({
    slaDeadline,
    orderStatus
}: Props) {
    const sla = getSlaIndicator(slaDeadline, orderStatus);

    return (
        <div className={styles.card} style={{ borderLeft: `4px solid ${sla.color}` }}>
            <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
                <sla.icon size={28} style={{ color: sla.color }} />
                <div>
                    <span className={styles.label}>Hạn SLA giao hàng</span>
                    <h4 style={{ fontSize: "1.1rem", fontWeight: "700", margin: "0.15rem 0" }}>
                        {formatDateTime(slaDeadline)}
                    </h4>
                    <span style={{ fontSize: "0.85rem", color: sla.color, fontWeight: "500" }}>
                        {sla.text}
                    </span>
                </div>
            </div>
        </div>
    );
}