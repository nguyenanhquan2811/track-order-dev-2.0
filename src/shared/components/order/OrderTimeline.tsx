import { OrderStatus, PaymentStatus, TypeNotification } from "@prisma/client";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import styles from "@/shared/components/order/detail.module.css";

type Props = {
    embedded?: boolean;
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
        orderId: number | null;
        typeNotification?: TypeNotification | null;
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

type StatusLog = Props["statusLogs"][number];

function statusTitle(log: StatusLog) {
    const to = STATUS_LABELS[log.toStatus];
    if (log.fromStatus === log.toStatus) {
        if (
            log.typeNotification === TypeNotification.UPDATE_ORDER_STATUS &&
            log.toStatus === OrderStatus.CUT_ORDER_CREATED
        ) {
            return "Đổi hướng lệnh cắt";
        }
        return "Thay đổi thông tin đơn hàng";
    }
    if (!log.fromStatus && log.toStatus === OrderStatus.CUT_ORDER_CREATED) {
        return "Tạo đơn (Lệnh cắt)";
    }
    if (!log.fromStatus) return to;
    return `${STATUS_LABELS[log.fromStatus]} ➜ ${to}`;
}

export default function OrderTimeline({ embedded = false, statusLogs }: Props) {
    const content = statusLogs.length === 0 ? (
        <p style={{ color: "var(--color-muted, #52677d)", fontSize: "0.9rem", margin: 0 }}>
            Chưa có cập nhật.
        </p>
    ) : (
        <div className={styles.timeline}>
            {statusLogs.map((log) => (
                <div key={log.id} className={styles.timelineItem}>
                    <div
                        className={styles.timelineDot}
                        style={{
                            backgroundColor: STATUS_COLORS[log.toStatus],
                        }}
                    />

                    <div className={styles.timelineContent}>
                        <div className={styles.timelineHeader}>
                            <span className={styles.timelineTitle}>
                                {statusTitle(log)}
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
                                🔄 Thanh toán: {PAYMENT_LABELS[log.fromPayment || "NOT_CONFIRMED"]} ➜ {PAYMENT_LABELS[log.toPayment]}
                            </span>
                        )}

                        {/* Thay đổi shipper */}
                        {(log.newDeliveryPerson || log.newDeliveryPerson === null) &&
                            log.oldDeliveryPerson?.id !== log.newDeliveryPerson?.id && (
                                <p className={styles.timelineNote}>
                                    🔄 Điều phối: {log.oldDeliveryPerson ? log.oldDeliveryPerson.name + " ➜ " : " "}
                                    {log.newDeliveryPerson?.name || "Đã hủy gán"}
                                </p>
                            )}

                        {/* Thay đổi địa chỉ */}
                        {(log.newDeliveryAddress || log.newDeliveryAddress === null) &&
                            log.oldDeliveryAddress !== log.newDeliveryAddress && (
                                <p className={styles.timelineNote}>
                                    🔄 Địa chỉ: {log.oldDeliveryAddress ? log.oldDeliveryAddress + " ➜ " : " "}
                                    {log.newDeliveryAddress || "Đã hủy gán"}
                                </p>
                            )}

                        {/* Thay đổi xe */}
                        {(log.newVehicleInfo || log.newVehicleInfo === null) &&
                            log.oldVehicleInfo !== log.newVehicleInfo && (
                                <p className={styles.timelineNote}>
                                    🔄 Xe: {log.oldVehicleInfo ? log.oldVehicleInfo + " ➜ " : " "}
                                    {log.newVehicleInfo || "Đã hủy gán"}
                                </p>
                            )}

                        {/* Ghi chú */}
                        {log.note && <p className={styles.timelineNote}>{log.note}</p>}
                    </div>
                </div>
            ))}
        </div>
    );

    if (embedded) {
        return content;
    }

    return (
        <div className={styles.card}>
            <h3 className={styles.cardTitle}>Lịch sử cập nhật (Timeline)</h3>
            {content}
        </div>
    );
}
