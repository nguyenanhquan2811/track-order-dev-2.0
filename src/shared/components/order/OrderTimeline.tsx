import { OrderStatus, PaymentStatus } from "@prisma/client";
import type { ProductionHistoryEntry } from "@/modules/orders/productionQueries";
import { historicalProductionStageLabel } from "@/modules/orders/productionStageLabels";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import styles from "@/shared/components/order/detail.module.css";


type Props = {
    embedded?: boolean;
    statusLabels?: Partial<Record<number, { from?: string; to?: string }>>;
    productionEvents?: readonly ProductionHistoryEntry[];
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

function compatibleTransitions(action: string): readonly [OrderStatus | null, OrderStatus][] {
    switch (action) {
        case "MARK_NO_STOCK": return [[OrderStatus.CREATED, OrderStatus.NO_STOCK]];
        case "CREATE_CUT_ORDER": return [
            [OrderStatus.NO_STOCK, OrderStatus.CUT_ORDER_CREATED],
            [null, OrderStatus.CUT_ORDER_CREATED],
        ];
        case "CONFIRM_SUPPLIER_ORDER": return [[OrderStatus.CUT_ORDER_CREATED, OrderStatus.SUPPLIER_ORDERED]];
        case "START_PULLING": return [[OrderStatus.SUPPLIER_ORDERED, OrderStatus.PULLING]];
        case "CONFIRM_WAREHOUSE_RECEIPT": return [[OrderStatus.PULLING, OrderStatus.WAREHOUSE_RECEIVED]];
        case "CONFIRM_STOCK_READY": return [[OrderStatus.WAREHOUSE_RECEIVED, OrderStatus.STOCK_READY]];
        case "START_CUTTING": return [[OrderStatus.NO_STOCK, OrderStatus.PREPARING]];
        case "FINISH_CUTTING": return [[OrderStatus.PREPARING, OrderStatus.PREPARED]];
        default: return [];
    }
}

function stageLabel(stage: string | null) {
    return stage && Object.hasOwn(historicalProductionStageLabel, stage)
        ? historicalProductionStageLabel[stage as keyof typeof historicalProductionStageLabel] : null;
}

function productionTitle(event: ProductionHistoryEntry, log?: StatusLog) {
    if (event.action === "CREATE_CUT_ORDER" && log?.fromStatus === null && log.toStatus === OrderStatus.CUT_ORDER_CREATED) {
        return "Tạo đơn (Lệnh cắt)";
    }
    const from = stageLabel(event.fromStage) ?? (log?.fromStatus ? STATUS_LABELS[log.fromStatus] : null);
    const to = event.action === "CLOSE_CASE" ? "Đóng hồ sơ đợt cắt" : stageLabel(event.toStage);
    return from && to ? `${from} ➜ ${to}` : to ?? "Cập nhật tiến độ lệnh cắt";
}

function statusTitle(log: StatusLog, labels: Props["statusLabels"]) {
    const to = labels?.[log.id]?.to ?? STATUS_LABELS[log.toStatus];
    if (log.fromStatus === log.toStatus) return "Thay đổi thông tin đơn hàng";
    if (!log.fromStatus && log.toStatus === OrderStatus.CUT_ORDER_CREATED) {
        return labels?.[log.id]?.to ?? "Tạo đơn (Lệnh cắt)";
    }
    if (!log.fromStatus) return to;
    return `${labels?.[log.id]?.from ?? STATUS_LABELS[log.fromStatus]} ➜ ${to}`;
}

function timelineEntries(statusLogs: Props["statusLogs"], productionEvents: readonly ProductionHistoryEntry[]) {
    type Entry = { key: string; time: Date; log?: StatusLog; production?: ProductionHistoryEntry };
    const matched = new Set<number>();
    const entries: Entry[] = productionEvents.map((production) => {
        const pairs = compatibleTransitions(production.action);
        // PostgreSQL assigns both createdAt defaults in the same transaction. Use
        // exact transition/time/actor only; keep both rows if the evidence is ambiguous.
        const candidates = pairs.length > 0 ? statusLogs.filter((log) =>
            pairs.some(([from, to]) => log.fromStatus === from && log.toStatus === to) &&
            log.changedById === production.actorId &&
            log.createdAt.getTime() === production.createdAt.getTime()) : undefined;
        const log = candidates && candidates.length === 1 && !matched.has(candidates[0].id) ? candidates[0] : undefined;
        if (log) matched.add(log.id);
        return { key: `production:${production.id}`, time: production.createdAt, production, log };
    });
    for (const log of statusLogs) {
        if (!matched.has(log.id)) entries.push({ key: `status:${log.id}`, time: log.createdAt, log });
    }
    return entries.sort((a, b) => b.time.getTime() - a.time.getTime() || (a.production && b.production
        ? b.production.cycle - a.production.cycle || b.production.version - a.production.version : 0));
}

export default function OrderTimeline({ embedded = false, statusLogs, statusLabels, productionEvents = [] }: Props) {
    const entries = timelineEntries(statusLogs, productionEvents);
    const content = entries.length === 0 ? (
        <p style={{ color: "var(--color-muted, #52677d)", fontSize: "0.9rem", margin: 0 }}>
            Chưa có cập nhật.
        </p>
    ) : (
        <div className={styles.timeline}>
            {entries.map(({ key, time, log, production }) => (
                <div key={key} className={styles.timelineItem}>
                    <div
                        className={styles.timelineDot}
                        style={{
                            backgroundColor: STATUS_COLORS[
                                log?.toStatus ??
                                (production?.toStage === "STOCK_READY" ? OrderStatus.STOCK_READY
                                    : production?.toStage === "WAREHOUSE_RECEIVED" ? OrderStatus.WAREHOUSE_RECEIVED
                                    : production?.toStage === "PULLING" ? OrderStatus.PULLING
                                    : production?.toStage === "SUPPLIER_ORDERED" ? OrderStatus.SUPPLIER_ORDERED
                                    : production?.toStage === "CUT_ORDER_CREATED" ? OrderStatus.CUT_ORDER_CREATED
                                    : production?.toStage === "CUT" ? OrderStatus.PREPARED
                                    : production?.toStage === "CUTTING" ? OrderStatus.PREPARING
                                    : OrderStatus.NO_STOCK)
                            ],
                        }}
                    />

                    <div className={styles.timelineContent}>
                        <div className={styles.timelineHeader}>
                            <span className={styles.timelineTitle}>
                                {production ? productionTitle(production, log) : log && statusTitle(log, statusLabels)}
                            </span>
                            <span className={styles.timelineTime}>
                                {formatDateTime(time)}
                            </span>
                        </div>

                        {production ? <span className={styles.timelineUser}>
                            Đợt {production.cycle} · Người cập nhật: <strong>{production.actorName || "Không còn thông tin"}</strong>
                        </span> : log && <span className={styles.timelineUser}>
                            Người cập nhật: <strong>{log.changedBy?.name || "Hệ thống"}</strong>{" "}
                            ({log.changedBy?.role?.name || "Tự động"})
                        </span>}

                        {/* Thay đổi thanh toán */}
                        {log?.toPayment && log.fromPayment !== log.toPayment && (
                            <span className={styles.timelineNote}>
                                🔄 Thanh toán: {PAYMENT_LABELS[log.fromPayment || "NOT_CONFIRMED"]} ➜ {PAYMENT_LABELS[log.toPayment]}
                            </span>
                        )}

                        {/* Thay đổi shipper */}
                        {log && (log.newDeliveryPerson || log.newDeliveryPerson === null) &&
                            log.oldDeliveryPerson?.id !== log.newDeliveryPerson?.id && (
                                <p className={styles.timelineNote}>
                                    🔄 Điều phối: {log.oldDeliveryPerson ? log.oldDeliveryPerson.name + " ➜ " : " "}
                                    {log.newDeliveryPerson?.name || "Đã hủy gán"}
                                </p>
                            )}

                        {/* Thay đổi địa chỉ */}
                        {log && (log.newDeliveryAddress || log.newDeliveryAddress === null) &&
                            log.oldDeliveryAddress !== log.newDeliveryAddress && (
                                <p className={styles.timelineNote}>
                                    🔄 Địa chỉ: {log.oldDeliveryAddress ? log.oldDeliveryAddress + " ➜ " : " "}
                                    {log.newDeliveryAddress || "Đã hủy gán"}
                                </p>
                            )}

                        {/* Thay đổi xe */}
                        {log && (log.newVehicleInfo || log.newVehicleInfo === null) &&
                            log.oldVehicleInfo !== log.newVehicleInfo && (
                                <p className={styles.timelineNote}>
                                    🔄 Xe: {log.oldVehicleInfo ? log.oldVehicleInfo + " ➜ " : " "}
                                    {log.newVehicleInfo || "Đã hủy gán"}
                                </p>
                            )}

                        {/* Ghi chú */}
                        {log?.note && <p className={styles.timelineNote}>{log.note}</p>}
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
