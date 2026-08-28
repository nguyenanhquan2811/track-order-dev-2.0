import { OrderStatus, PaymentStatus, OrderType, OrderDelivery } from "@prisma/client";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS, ORDER_DELIVERY_LABELS, ORDER_TYPE_DETAIL_LABELS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import OrderBasicInforEdit from "@/shared/components/order/OrderBasicInforEdit";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { CopyButton } from "@/shared/components/order/Copy";
import GenerateTrackingLinkButton from "@/modules/tracking/client/GenerateTrackingLinkButton";

import styles from "@/shared/components/order/detail.module.css";

type orderProps = {
    orderId: number;
    version: number;
    orderStatus: OrderStatus;
    orderCode: string;
    createdAt: Date;
    createdBy: { name: string };
    customerName: string;
    orderType: OrderType;
    orderDelivery: OrderDelivery;
    paymentStatus: PaymentStatus;
    salesNote: string | null;
    totalAmount: string | null;
    // Permissions array from session – used to conditionally show edit buttons
    permissions: string[];
};

export default async function OrderBasicInfor({
    orderId,
    version,
    orderStatus,
    orderCode,
    createdAt,
    createdBy,
    customerName,
    orderType,
    orderDelivery,
    paymentStatus,
    salesNote,
    totalAmount,
    permissions,
}: orderProps) {
    return (
        <div className={styles.card}>
            <div style={{ display: "flex", justifyContent: "space-between", flex: 1 }}>
                <div>
                    <h2 className={styles.orderTitle} style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        {orderCode}
                        <CopyButton text={orderCode} />
                    </h2>
                    <p className={styles.createdInfo}>
                        Tạo ngày: {formatDateTime(createdAt)} bởi {createdBy.name}
                    </p>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", flexWrap: "wrap" }}>

                    {hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_BASIC) &&
                        (
                            // nút edit thông tin cơ bản
                            <OrderBasicInforEdit
                                key={orderId}
                                orderId={orderId}
                                version={version}
                                orderCode={orderCode}
                                customerName={customerName}
                                orderType={orderType}
                                orderDelivery={orderDelivery}
                                salesNote={salesNote || null}
                                totalAmount={totalAmount}
                                paymentStatus={paymentStatus}
                                permissions={permissions}
                            />
                        )
                    }

                    {hasPermission(permissions, PERMISSIONS.ORDER.VIEW_DETAIL_PUBLIC) &&
                        (
                            // lấy link tra cứu đơn hàng công khai cho khách hàng
                            <GenerateTrackingLinkButton orderCode={orderCode} />
                        )
                    }
                </div>

            </div>

            {/* Thông tin cơ bản */}
            <div className={styles.gridInfo}>
                <div className={styles.infoGroup}>
                    <span className={styles.label}>Khách hàng</span>
                    <span className={styles.value} style={{ fontSize: "1.1rem", color: "var(--color-primary)" }}>
                        {customerName}
                    </span>
                </div>

                <div className={styles.infoGroup}>
                    <span className={styles.label}>Ghi chú bán hàng</span>
                    <span className={styles.value} style={{ fontStyle: "italic", fontWeight: 800, backgroundColor: "var(--color-note)", color: "var(--color-primary)" }}>
                        {salesNote || "(Không có)"}
                    </span>
                </div>

                <div className={styles.infoGroup}>
                    <span className={styles.label}>Loại đơn hàng</span>
                    <span className={styles.value}>
                        {ORDER_TYPE_DETAIL_LABELS[orderType]}
                    </span>
                </div>

                <div className={styles.infoGroup}>
                    <span className={styles.label}>Phương thức nhận hàng</span>
                    <span className={styles.value}>
                        {ORDER_DELIVERY_LABELS[orderDelivery]}
                    </span>
                </div>

                {/*  */}
                <div className={styles.infoGroup}>
                    <span className={styles.label}>Trạng thái thanh toán</span>
                    <span className={styles.value}>
                        {PAYMENT_LABELS[paymentStatus]}
                    </span>
                </div>

                <div className={styles.infoGroup}>
                    <span className={styles.label}>Số tiền cần thanh toán</span>
                    <span className={styles.value}>
                        {totalAmount === null
                            ? "Chưa có (đơn legacy/tiền mặt)"
                            : `${new Intl.NumberFormat("vi-VN").format(Number(totalAmount))} ₫`}
                    </span>
                </div>

                {/*  */}
                <div className={styles.infoGroup}>
                    <span className={styles.label}>Trạng thái đơn hàng</span>
                    <span
                        className={styles.badge}
                        style={{
                            backgroundColor: STATUS_COLORS[orderStatus],
                            color: "white",
                            // border: `1px solid ${STATUS_COLORS[orderStatus]}33`,
                            borderRadius: "1rem",
                            fontSize: "1rem",
                            padding: "0.35rem 0.75rem",
                            boxShadow: "0 0 10px 0 " + STATUS_COLORS[orderStatus],
                            width: "fit-content"
                        }
                        }
                    >
                        {STATUS_LABELS[orderStatus]}
                    </span>
                </div>
            </div>
        </div >
    );
}
