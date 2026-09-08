import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { getAuditLogs } from "@/modules/audit/queries";
import { formatDateTime } from "@/shared/utils/dateTime";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import styles from "./page.module.css";
import Link from "next/link";
import { Search, History } from "lucide-react";


export default async function AuditLogPage({
    searchParams,
}: {
    searchParams: Promise<{ search?: string }>;
}) {
    await requireBusinessActionV1(BUSINESS_ACTIONS.AUDIT.ORDER_HISTORY_VIEW, undefined);

    const params = await searchParams;
    const logs = await getAuditLogs(params.search);

    return (
        <section className={styles.container}>
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <History size={24} className={styles.titleIcon} />
                        Lịch sử thay đổi đơn hàng
                    </h1>
                    <p className={styles.description}>
                        Toàn bộ lịch sử thao tác: ai tạo, ai cập nhật, chuyển trạng thái nào, lúc nào.
                    </p>
                </div>
            </div>

            {/* Thanh tìm kiếm */}
            <div className={styles.toolbar}>
                <form method="GET" action="/audit" className={styles.searchForm}>
                    <div className={styles.searchWrapper}>
                        <Search size={16} className={styles.searchIcon} />
                        <input
                            type="text"
                            name="search"
                            defaultValue={params.search || ""}
                            placeholder="Lọc theo mã đơn hoặc tên khách hàng, VD: BH86868... Lê Chi..."
                            className={styles.searchInput}
                            autoFocus
                        />
                    </div>
                    <button type="submit" className={styles.searchBtn}>Tìm kiếm</button>
                    {params.search && (
                        <Link href="/audit" className={styles.resetLink} prefetch={false}>
                            Xóa bộ lọc
                        </Link>
                    )}
                </form>

                {params.search && (
                    <span className={styles.filterBadge}>
                        🔍 Đang lọc: {params.search}
                    </span>
                )}
            </div>

            <div className={styles.statsBar}>
                {params.search
                    ? `Tìm thấy ${logs.length} bản ghi cho mã đơn "${params.search}"`
                    : `Hiển thị ${logs.length} bản ghi gần nhất`}
            </div>

            <div className={styles.tableCard}>
                {logs.length === 0 ? (
                    <div className={styles.emptyState}>
                        <h3 className={styles.emptyTitle}>Không tìm thấy lịch sử</h3>
                        <p>Không có bản ghi nào khớp với mã đơn &quot;{params.search}&quot;.</p>
                    </div>
                ) : (
                    <div className={styles.tableScroll}>
                        <table className={styles.table}>
                            <thead>
                                <tr>
                                    <th>Mã đơn</th>
                                    <th>Người thực hiện</th>
                                    <th>Chuyển trạng thái</th>
                                    <th>Thanh toán</th>
                                    <th>Thay đổi chi tiết</th>
                                    <th>Ghi chú</th>
                                    <th>Thời điểm</th>
                                </tr>
                            </thead>
                            <tbody>
                                {logs.map((log) => {
                                    const hasShipperChange = log.oldDeliveryPerson?.id !== log.newDeliveryPerson?.id;
                                    const hasAddressChange = log.oldDeliveryAddress !== log.newDeliveryAddress;
                                    const hasVehicleChange = log.oldVehicleInfo !== log.newVehicleInfo;
                                    const hasDispatchChange = log.oldDispatchNote !== log.newDispatchNote;
                                    const hasPaymentChange = log.fromPayment !== log.toPayment && log.toPayment;
                                    const hasStatusChange = log.fromStatus !== log.toStatus;

                                    return (
                                        <tr key={log.id}>
                                            {/* Mã đơn */}
                                            <td>
                                                {log.order ? (
                                                    <>
                                                        <Link
                                                            href={`/orders/${log.order.id}`}
                                                            className={styles.orderCodeLink}
                                                            prefetch={false}
                                                        >
                                                            {log.order.orderCode}
                                                        </Link>
                                                        <div className={styles.customerName}>{log.order.customerName}</div>
                                                    </>
                                                ) : (
                                                    <span className={styles.customerName}>Đơn đã xóa</span>
                                                )}
                                            </td>

                                            {/* Người thực hiện */}
                                            <td>
                                                <div className={styles.actorName}>
                                                    {log.changedBy?.name || "Hệ thống"}
                                                </div>
                                                <div className={styles.actorRole}>
                                                    {log.changedBy?.role?.name || "Tự động"}
                                                </div>
                                            </td>

                                            {/* Chuyển trạng thái đơn */}
                                            <td>
                                                <div className={styles.statusTransition}>
                                                    {log.fromStatus ? (
                                                        <>
                                                            {hasStatusChange && (
                                                                <>
                                                                    <span
                                                                        className={styles.statusBadge}
                                                                        style={{
                                                                            background: `${STATUS_COLORS[log.toStatus]}`,
                                                                            color: STATUS_TEXT_COLORS[log.toStatus],
                                                                        }}
                                                                    >
                                                                        {STATUS_LABELS[log.toStatus]}
                                                                    </span>
                                                                    <span className={styles.arrow}> ↑ </span>
                                                                </>
                                                            )}
                                                            <span
                                                                className={styles.statusBadge}
                                                                style={{
                                                                    // background: `${STATUS_COLORS[log.fromStatus]}`,
                                                                    color: STATUS_TEXT_COLORS[log.fromStatus],
                                                                }}
                                                            >
                                                                {STATUS_LABELS[log.fromStatus]}
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <span
                                                            className={styles.statusBadge}
                                                            style={{
                                                                background: `${STATUS_COLORS[log.toStatus]}`,
                                                                color: STATUS_TEXT_COLORS[log.toStatus],
                                                            }}
                                                        >
                                                            ✦ {STATUS_LABELS[log.toStatus]}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Thanh toán */}
                                            <td>
                                                {hasPaymentChange ? (
                                                    <div className={styles.changesList}>
                                                        <span className={styles.changeItem}>
                                                            {PAYMENT_LABELS[log.fromPayment ?? "NOT_CONFIRMED"]}
                                                            {" "}→{" "}
                                                            <strong>{PAYMENT_LABELS[log.toPayment!]}</strong>
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span style={{ color: "var(--color-muted)", fontSize: "0.8rem" }}>—</span>
                                                )}
                                            </td>

                                            {/* Thay đổi chi tiết vận chuyển */}
                                            <td>
                                                <div className={styles.changesList}>
                                                    {hasShipperChange && (
                                                        <div className={styles.changeItem}>
                                                            <span className={styles.changeItemLabel}>Shipper: </span>
                                                            {log.oldDeliveryPerson?.name || "—"}
                                                            {" → "}
                                                            {log.newDeliveryPerson?.name || "Đã hủy gán"}
                                                        </div>
                                                    )}
                                                    {hasAddressChange && (
                                                        <div className={styles.changeItem}>
                                                            <span className={styles.changeItemLabel}>Địa chỉ: </span>
                                                            {log.oldDeliveryAddress || "—"}
                                                            {" → "}
                                                            {log.newDeliveryAddress || "Đã xóa"}
                                                        </div>
                                                    )}
                                                    {hasVehicleChange && (
                                                        <div className={styles.changeItem}>
                                                            <span className={styles.changeItemLabel}>Xe: </span>
                                                            {log.oldVehicleInfo || "—"}
                                                            {" → "}
                                                            {log.newVehicleInfo || "Đã xóa"}
                                                        </div>
                                                    )}
                                                    {hasDispatchChange && (
                                                        <div className={styles.changeItem}>
                                                            <span className={styles.changeItemLabel}>Ghi chú ĐP: </span>
                                                            {log.oldDispatchNote || "—"}
                                                            {" → "}
                                                            {log.newDispatchNote || "Đã xóa"}
                                                        </div>
                                                    )}
                                                    {!hasShipperChange && !hasAddressChange && !hasVehicleChange && !hasDispatchChange && (
                                                        <span style={{ color: "var(--color-muted)", fontSize: "0.8rem" }}>—</span>
                                                    )}
                                                </div>
                                            </td>

                                            {/* Ghi chú */}
                                            <td>
                                                {log.note ? (
                                                    <span className={styles.noteText}>{log.note}</span>
                                                ) : (
                                                    <span style={{ color: "var(--color-muted)", fontSize: "0.8rem" }}>—</span>
                                                )}
                                            </td>

                                            {/* Thời điểm */}
                                            <td>
                                                <span className={styles.timeText}>
                                                    {formatDateTime(log.createdAt)}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </section>
    );
}
