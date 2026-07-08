// app/orders/[id]/components/OrderSlaCard.tsx
import { OrderStatus } from "@prisma/client";
import { CheckCircle, Clock, AlertTriangle, Ban } from "lucide-react";
import { formatDateTime } from "@/shared/utils/data";
import { getSlaIndicator } from "@/modules/orders/transitions";
import styles from "@/shared/components/order/detail.module.css";

type Props = {
    slaDeadline: Date;
    orderStatus: OrderStatus;
};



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
                    <span style={{ fontSize: "0.85rem", color: sla.color, fontWeight: sla.fontWeight }}>
                        {sla.text}
                    </span>
                </div>
            </div>
        </div>
    );
}