import { OrderStatus, PaymentStatus } from "@prisma/client";
import { STATUS_LABELS, STATUS_COLORS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/data";
import styles from "@/shared/components/order/detail.module.css";


type Props = {
    statusLogs: ({
        changedBy: {
            name: string;
            id: number;
            phone_number: string;
            role: {
                name: string | null;
            } | null;
        } | null;
        oldDeliveryPerson: {
            name: string;
            id: number;
        } | null;
        newDeliveryPerson: {
            name: string;
            id: number;
        } | null;
    } & {
        id: number;
        createdAt: Date;
        orderId: number;
        fromStatus: OrderStatus | null;
        toStatus: OrderStatus;
        fromPayment: PaymentStatus | null;
        toPayment: PaymentStatus | null;
        note: string | null;
        changedById: number | null;
        oldDeliveryPersonId: number | null;
        oldDeliveryAddress: string | null;
        newDeliveryAddress: string | null;
        oldVehicleInfo: string | null;
        newVehicleInfo: string | null;
    })[]
}

// định nghĩa label thanh toán 
const paymentLabels: Record<PaymentStatus, string> = {
    PAID: "Đã thanh toán",
    PAY_LATER: "Thanh toán sau",
    NOT_CONFIRMED: "Chưa chốt",
    DEBT: "Công nợ",
};

export default function OrderTimeline({ statusLogs }: Props) {
    return (
        <div className={styles.card}>
            <h3 className={styles.cardTitle}>Lịch sử cập nhật (Timeline)</h3>

            <div className={styles.timeline}>
                {statusLogs.map((log) => (
                    <div key={log.id} className={styles.timelineItem}>
                        <div
                            className={styles.timelineDot}
                            style={{ backgroundColor: STATUS_COLORS[log.toStatus] }}
                        />

                        <div className={styles.timelineContent}>
                            <div className={styles.timelineHeader}>
                                <span className={styles.timelineTitle}>
                                    {log.fromStatus && log.toStatus && log.fromStatus !== log.toStatus
                                        ? `${STATUS_LABELS[log.fromStatus]} ➜ ${STATUS_LABELS[log.toStatus]}`
                                        : STATUS_LABELS[log.toStatus]}
                                </span>
                                <span className={styles.timelineTime}>
                                    {formatDateTime(log.createdAt)}
                                </span>
                            </div>

                            <span className={styles.timelineUser}>
                                Người cập nhật: <strong>{log.changedBy?.name || "Hệ thống"}</strong>{" "}
                                ({log.changedBy?.role?.name || "Tự động"})
                            </span>

                            {/* Thay đổi thanh toán */}
                            {log.toPayment && log.fromPayment !== log.toPayment && (
                                <span className={styles.timelineNote}>
                                    🔄 Thanh toán: {paymentLabels[log.fromPayment || "NOT_CONFIRMED"]} ➜ {paymentLabels[log.toPayment]}
                                </span>
                            )}

                            {/* Thay đổi shipper */}
                            {(log.newDeliveryPerson || log.newDeliveryPerson === null) &&
                                log.oldDeliveryPerson?.id !== log.newDeliveryPerson?.id && (
                                    <p className={styles.timelineNote}>
                                        🔄 Điều phối: {log.oldDeliveryPerson?.name || "—"}
                                        ➜ {log.newDeliveryPerson?.name || "Đã hủy gán"}
                                    </p>
                                )}

                            {/* Thay đổi địa chỉ */}
                            {(log.newDeliveryAddress || log.newDeliveryAddress === null) &&
                                log.oldDeliveryAddress !== log.newDeliveryAddress && (
                                    <p className={styles.timelineNote}>
                                        🔄 Địa chỉ: {log.oldDeliveryAddress || "—"}
                                        ➜ {log.newDeliveryAddress || "Đã hủy gán"}
                                    </p>
                                )}

                            {/* Thay đổi xe */}
                            {(log.newVehicleInfo || log.newVehicleInfo === null) &&
                                log.oldVehicleInfo !== log.newVehicleInfo && (
                                    <p className={styles.timelineNote}>
                                        🔄 Xe: {log.oldVehicleInfo || "—"}
                                        ➜ {log.newVehicleInfo || "Đã hủy gán"}
                                    </p>
                                )}

                            {/* Ghi chú */}
                            {log.note && <p className={styles.timelineNote}>{log.note}</p>}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}