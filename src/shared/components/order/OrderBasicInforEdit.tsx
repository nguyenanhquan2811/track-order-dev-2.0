"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { updateBasicInfoCommand } from "@/modules/orders/actions";
import { OrderDelivery, OrderType, PaymentStatus } from "@prisma/client";
import { ORDER_TYPE_DETAIL_LABELS } from "@/modules/orders/transitions";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";

type orderProps = {
    orderId: number;
    version: number;
    orderCode: string;
    customerName: string;
    orderType: string;
    orderDelivery: string;
    salesNote: string | null;
    totalAmount: string | null;
    paymentStatus: PaymentStatus;
    permissions: string[];
};

interface BasicSnapshot {
    customerName: string;
    orderType: OrderType;
    orderDelivery: OrderDelivery;
    salesNote: string | null;
    totalAmount: string | null;
}

interface BasicDirtyFields {
    customerName: boolean;
    orderType: boolean;
    orderDelivery: boolean;
    salesNote: boolean;
    totalAmount: boolean;
}

const CLEAN_BASIC_FIELDS: BasicDirtyFields = {
    customerName: false,
    orderType: false,
    orderDelivery: false,
    salesNote: false,
    totalAmount: false,
};

function normalizeNote(value: string | null | undefined): string | null {
    return value?.trim() || null;
}

function basicSnapshotEquals(left: BasicSnapshot, right: BasicSnapshot): boolean {
    return left.customerName === right.customerName &&
        left.orderType === right.orderType &&
        left.orderDelivery === right.orderDelivery &&
        left.salesNote === right.salesNote &&
        left.totalAmount === right.totalAmount;
}

export default function OrderBasicInforEdit({
    orderId,
    version,
    orderCode,
    customerName,
    orderType,
    orderDelivery,
    salesNote,
    totalAmount,
    paymentStatus,
    permissions,
}: orderProps) {
    const [isEditing, setIsEditing] = useState(false);
    const { feedback, setError, clearFeedback } = useFeedback();
    const [isLoading, setIsLoading] = useState(false);
    const router = useRouter();
    const refresh = useCallback(() => router.refresh(), [router]);
    const { markDirty, markClean } = useDirtyGuard(refresh);
    const [currentVersion, setCurrentVersion] = useState(version);

    // 
    const [localOrderCode] = useState(orderCode);
    const [localCustomerName, setLocalCustomerName] = useState(customerName);
    const [localOrderType, setLocalOrderType] = useState<OrderType>(orderType as OrderType);
    const [localOrderDelivery, setLocalOrderDelivery] = useState<OrderDelivery>(orderDelivery as OrderDelivery);
    const [localSalesNote, setLocalSalesNote] = useState(salesNote || "");
    const [localTotalAmount, setLocalTotalAmount] = useState(totalAmount ?? "");
    const initialSnapshot: BasicSnapshot = {
        customerName,
        orderType: orderType as OrderType,
        orderDelivery: orderDelivery as OrderDelivery,
        salesNote: normalizeNote(salesNote),
        totalAmount,
    };
    const [acknowledged, setAcknowledged] = useState(initialSnapshot);
    const [dirtyFields, setDirtyFields] = useState<BasicDirtyFields>(CLEAN_BASIC_FIELDS);
    const [pendingRemote, setPendingRemote] = useState<BasicSnapshot | null>(null);
    const lastServerSnapshotRef = useRef(initialSnapshot);
    const isDirty = Object.values(dirtyFields).some(Boolean);

    useEffect(() => {
        if (isDirty) markDirty();
        else markClean();
    }, [isDirty, markClean, markDirty]);

    useEffect(() => {
        const latest: BasicSnapshot = {
            customerName,
            orderType: orderType as OrderType,
            orderDelivery: orderDelivery as OrderDelivery,
            salesNote: normalizeNote(salesNote),
            totalAmount,
        };
        const timer = window.setTimeout(() => {
            setCurrentVersion((current) => Math.max(current, version));
            if (!basicSnapshotEquals(lastServerSnapshotRef.current, latest)) {
                if (isDirty) {
                    setPendingRemote(latest);
                } else {
                    setLocalCustomerName(latest.customerName);
                    setLocalOrderType(latest.orderType);
                    setLocalOrderDelivery(latest.orderDelivery);
                    setLocalSalesNote(latest.salesNote ?? "");
                    setLocalTotalAmount(latest.totalAmount ?? "");
                    setAcknowledged(latest);
                }
                lastServerSnapshotRef.current = latest;
            }
        }, 0);
        return () => window.clearTimeout(timer);
    }, [customerName, isDirty, orderDelivery, orderType, salesNote, totalAmount, version]);

    function acceptRemoteChange() {
        if (!pendingRemote) return;
        setLocalCustomerName(pendingRemote.customerName);
        setLocalOrderType(pendingRemote.orderType);
        setLocalOrderDelivery(pendingRemote.orderDelivery);
        setLocalSalesNote(pendingRemote.salesNote ?? "");
        setLocalTotalAmount(pendingRemote.totalAmount ?? "");
        setAcknowledged(pendingRemote);
        setDirtyFields(CLEAN_BASIC_FIELDS);
        setPendingRemote(null);
    }

    function continueEditing() {
        if (!pendingRemote) return;
        const nextDraft: BasicSnapshot = {
            customerName: dirtyFields.customerName ? localCustomerName.trim() : pendingRemote.customerName,
            orderType: dirtyFields.orderType ? localOrderType : pendingRemote.orderType,
            orderDelivery: dirtyFields.orderDelivery ? localOrderDelivery : pendingRemote.orderDelivery,
            salesNote: dirtyFields.salesNote ? normalizeNote(localSalesNote) : pendingRemote.salesNote,
            totalAmount: dirtyFields.totalAmount ? (localTotalAmount || null) : pendingRemote.totalAmount,
        };
        setLocalCustomerName(nextDraft.customerName);
        setLocalOrderType(nextDraft.orderType);
        setLocalOrderDelivery(nextDraft.orderDelivery);
        setLocalSalesNote(nextDraft.salesNote ?? "");
        setLocalTotalAmount(nextDraft.totalAmount ?? "");
        setAcknowledged(pendingRemote);
        setDirtyFields({
            customerName: nextDraft.customerName !== pendingRemote.customerName,
            orderType: nextDraft.orderType !== pendingRemote.orderType,
            orderDelivery: nextDraft.orderDelivery !== pendingRemote.orderDelivery,
            salesNote: nextDraft.salesNote !== pendingRemote.salesNote,
            totalAmount: nextDraft.totalAmount !== pendingRemote.totalAmount,
        });
        setPendingRemote(null);
    }

    function cancelEditing() {
        setLocalCustomerName(acknowledged.customerName);
        setLocalOrderType(acknowledged.orderType);
        setLocalOrderDelivery(acknowledged.orderDelivery);
        setLocalSalesNote(acknowledged.salesNote ?? "");
        setLocalTotalAmount(acknowledged.totalAmount ?? "");
        setDirtyFields(CLEAN_BASIC_FIELDS);
        setPendingRemote(null);
        clearFeedback();
        setIsEditing(false);
    }

    // Kiểm tra quyền chỉnh sửa đơn hàng
    if (!hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_BASIC)) {
        return null;
    }

    async function handleUpdate() {
        clearFeedback();
        setIsLoading(true);

        const changes = {
            ...(dirtyFields.customerName ? { customerName: localCustomerName.trim() } : {}),
            ...(dirtyFields.orderType ? { orderType: localOrderType } : {}),
            ...(dirtyFields.orderDelivery ? { orderDelivery: localOrderDelivery } : {}),
            ...(dirtyFields.salesNote ? { salesNote: normalizeNote(localSalesNote) } : {}),
            ...(dirtyFields.totalAmount ? { totalAmount: localTotalAmount || null } : {}),
        };
        const expected = {
            ...(dirtyFields.customerName ? { customerName: acknowledged.customerName } : {}),
            ...(dirtyFields.orderType ? { orderType: acknowledged.orderType } : {}),
            ...(dirtyFields.orderDelivery ? { orderDelivery: acknowledged.orderDelivery } : {}),
            ...(dirtyFields.salesNote ? { salesNote: acknowledged.salesNote } : {}),
            ...(dirtyFields.totalAmount ? { totalAmount: acknowledged.totalAmount } : {}),
        };

        try {
            const result = await updateBasicInfoCommand({ orderId, version: currentVersion, expected, ...changes });
            if (result.success) {
                setCurrentVersion(result.data.version);
                setAcknowledged({
                    customerName: localCustomerName.trim(),
                    orderType: localOrderType,
                    orderDelivery: localOrderDelivery,
                    salesNote: normalizeNote(localSalesNote),
                    totalAmount: localTotalAmount || null,
                });
                setDirtyFields(CLEAN_BASIC_FIELDS);
                setPendingRemote(null);
                clearFeedback();
                setIsEditing(false);
                refresh();
            } else {
                setError(result.error.message);
                refresh();
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Không thể cập nhật đơn hàng. Vui lòng thử lại.");
            refresh();
        } finally {
            setIsLoading(false);
        }
    }

    return (
        <div>
            {pendingRemote && (
                <ConfirmDialog
                    variant="warning"
                    title="Có cập nhật mới"
                    description="Có cập nhật mới cho thông tin cơ bản ghi đè thông tin đang chỉnh sửa. Bạn có muốn chấp nhận thay đổi hay tiếp tục chỉnh sửa?"
                    confirmText="Chấp nhận thay đổi"
                    cancelText="Tiếp tục chỉnh sửa"
                    onConfirm={acceptRemoteChange}
                    onCancel={continueEditing}
                />
            )}
            {isEditing ? (
                <div style={editableInfor}>
                    <ActionFeedback value={feedback} onDismiss={clearFeedback} />

                    {/* Số chứng từ  */}
                    <div style={editableField}>
                        <label>Số chứng từ</label> <br />
                        <input
                            type="text"
                            value={localOrderCode} // SỬA: Dùng State thay vì Props
                            disabled
                        // style={disabledInput}
                        />
                    </div>

                    {/* Tên khách hàng */}
                    <div style={editableField}>
                        <label>Tên khách hàng</label> <br />
                        <input
                            type="text"
                            value={localCustomerName} // SỬA: Dùng State thay vì Props
                            onChange={(e) => {
                                const value = e.target.value;
                                setLocalCustomerName(value);
                                setDirtyFields((current) => ({
                                    ...current,
                                    customerName: value.trim() !== acknowledged.customerName,
                                }));
                            }}
                            placeholder="Nhập tên khách hàng"
                            required
                        />
                    </div>

                    {/* Loại đơn hàng */}
                    <div style={editableField}>
                        <label>Loại đơn hàng</label> <br />
                        <select
                            value={localOrderType} // SỬA: Dùng State thay vì Props
                            onChange={(e) => {
                                const value = e.target.value as OrderType;
                                setLocalOrderType(value);
                                setDirtyFields((current) => ({ ...current, orderType: value !== acknowledged.orderType }));
                            }}
                        >
                            <option value="NORMAL4">{ORDER_TYPE_DETAIL_LABELS.NORMAL4}</option>
                            <option value="NORMAL6">{ORDER_TYPE_DETAIL_LABELS.NORMAL6}</option>
                            <option value="NORMAL8">{ORDER_TYPE_DETAIL_LABELS.NORMAL8}</option>
                            <option value="URGENT">{ORDER_TYPE_DETAIL_LABELS.URGENT}</option>
                        </select>
                    </div>

                    {/* Phương thức nhận hàng */}
                    <div style={editableField}>
                        <label>Phương thức nhận hàng</label> <br />
                        <select
                            value={localOrderDelivery} // SỬA: Dùng State thay vì Props
                            onChange={(e) => {
                                const value = e.target.value as OrderDelivery;
                                setLocalOrderDelivery(value);
                                setDirtyFields((current) => ({ ...current, orderDelivery: value !== acknowledged.orderDelivery }));
                            }}
                        >
                            <option value="DELIVERY">🚚 Nhà máy vận chuyển</option>
                            <option value="SELF_PICKUP">🏠 Khách tự đến lấy</option>
                        </select>
                    </div>

                    {/* Ghi chú bán hàng */}
                    <div style={editableField}>
                        <label>Ghi chú bán hàng</label> <br />
                        <textarea
                            value={localSalesNote}
                            onChange={(e) => {
                                const value = e.target.value;
                                setLocalSalesNote(value);
                                setDirtyFields((current) => ({
                                    ...current,
                                    salesNote: normalizeNote(value) !== acknowledged.salesNote,
                                }));
                            }}
                            placeholder="Ghi chú của Sales"
                            rows={3}
                        />
                    </div>

                    <div style={editableField}>
                        <label>Số tiền cần thanh toán (VND)</label> <br />
                        <input
                            value={localTotalAmount}
                            inputMode="numeric"
                            onChange={(event) => {
                                const value = event.target.value.replace(/\D/g, "").slice(0, 13);
                                setLocalTotalAmount(value);
                                setDirtyFields((current) => ({
                                    ...current,
                                    totalAmount: (value || null) !== acknowledged.totalAmount,
                                }));
                            }}
                            required={paymentStatus !== PaymentStatus.CASH}
                            disabled={paymentStatus === PaymentStatus.PAID || paymentStatus === PaymentStatus.AWAIT_APPROVAL}
                        />
                        {localTotalAmount && <small>{new Intl.NumberFormat("vi-VN").format(Number(localTotalAmount))} ₫</small>}
                        {(paymentStatus === PaymentStatus.PAID || paymentStatus === PaymentStatus.AWAIT_APPROVAL) && (
                            <small>Không thể sửa số tiền khi thanh toán đang chờ duyệt hoặc đã xác nhận.</small>
                        )}
                    </div>

                    {/* Nút lưu và hủy */}
                    <div style={buttonGroup}>
                        <button
                            style={saveButton}
                            onClick={handleUpdate}
                            disabled={isLoading || !isDirty || pendingRemote !== null} // Chặn bấm liên tục khi đang lưu
                        >
                            {isLoading ? "Đang lưu..." : "Lưu thay đổi"}
                        </button>
                        <button
                            style={cancelButton}
                            onClick={cancelEditing}
                            disabled={isLoading}
                        >
                            Hủy
                        </button>
                    </div>
                </div>
            ) : (
                <button style={editButton} onClick={() => { setIsEditing(true); clearFeedback(); }}>
                    <Pencil size={16} />
                    <p>Chỉnh sửa</p>
                </button>
            )}
        </div>
    );
}

/* New styles for OrderBasicInforEdit */
/* css tại đây để đóng gói dễ quản lý component*/
const editableInfor: React.CSSProperties = {
    position: "fixed", zIndex: "100",
    top: "80px",
    transform: "translateX(-50%)",
    left: "50%",
    minWidth: "20rem",

    background: "rgba(255, 255, 255, 0.2)",
    backdropFilter: "blur(12px)",
    borderRadius: "0.75rem",
    padding: "1.5rem",
    boxShadow: "0 8px 32px rgba(0, 0, 0, 0.1)",
    display: "flex",
    flexDirection: "column",
    gap: "1rem",
};

const editableField: React.CSSProperties = {
    fontWeight: "600",
    marginBottom: "0.3rem",
    display: "block",
};

// chung
const cancelButtonVssaveButton: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    padding: "0.75rem 1.5rem",
    border: "none",
    borderRadius: "0.4rem",

    fontWeight: "600",
    cursor: "pointer",
    transition: "transform 0.2s, background-color 0.2s",
    color: "var(--color-surface)",

};

// button save
const saveButton: React.CSSProperties = {
    ...cancelButtonVssaveButton,
    background: "var(--color-primary)",
};

// button cancel
const cancelButton: React.CSSProperties = {
    ...cancelButtonVssaveButton,
    background: "var(--color-danger)",
}

// button edit
const editButton: React.CSSProperties = {
    display: "flex",
    justifyContent: "center",
    gap: "5px",
    background: "var(--color-primary)",
    color: "var(--color-surface)",
    border: "none",
    borderRadius: "0.5rem",
    padding: "0.75rem 0.5rem",
    cursor: "pointer",
    transition: "background 0.2s, color 0.2s",
    fontSize: "calc(0.5vw + 1.2vh)",
    width: "100%"
}

const buttonGroup: React.CSSProperties = {
    display: "flex",
    flexWrap: "nowrap",
    gap: "0.5rem",
    justifyContent: "space-between",
}
