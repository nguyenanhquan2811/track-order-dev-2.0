"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { updateBasicInfoCommand } from "@/modules/orders/actions";
import { OrderDelivery, OrderStatus, OrderType, PaymentStatus } from "@prisma/client";
import { ORDER_DELIVERY_LABELS, ORDER_TYPE_DETAIL_LABELS } from "@/modules/orders/transitions";
import { Pencil, Save, AlertCircle } from "lucide-react";
import Loading from "@/shared/components/Loading";
import { useRouter } from "next/navigation";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { Modal } from "@/shared/components/Modal";
import { markPendingRestore } from "@/shared/components/navigation/scrollMemory";
import styles from "./OrderBasicInforEdit.module.css";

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
    orderStatus?: OrderStatus;
    isComplaintChild?: boolean;
    mode?: "modal" | "page";
    returnTo?: string;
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
    orderStatus,
    isComplaintChild = false,
    mode = "modal",
    returnTo,
}: orderProps) {
    const isPageMode = mode === "page";
    const [isEditing, setIsEditing] = useState(isPageMode);
    const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
    const { feedback, setError, clearFeedback } = useFeedback();
    const [isLoading, setIsLoading] = useState(false);
    const router = useRouter();
    const refresh = useCallback(() => router.refresh(), [router]);
    const { markDirty, markClean } = useDirtyGuard(refresh);
    const [currentVersion, setCurrentVersion] = useState(version);
    const customerNameInputRef = useRef<HTMLInputElement>(null);

    const detailHref =
        returnTo && returnTo !== "/orders"
            ? `/orders/${orderId}?returnTo=${encodeURIComponent(returnTo)}`
            : `/orders/${orderId}`;

    // X4: Khóa trường tiền, loại đơn và hình thức nhận hàng ở các trạng thái cuối của đơn.
    const isAmountLocked =
        orderStatus === OrderStatus.CANCELLED ||
        paymentStatus === PaymentStatus.PAID ||
        paymentStatus === PaymentStatus.AWAIT_APPROVAL;
    const isOrderTypeLocked =
        orderStatus === OrderStatus.DELIVERED ||
        orderStatus === OrderStatus.CANCELLED;
    const isOrderDeliveryLocked =
        orderStatus === OrderStatus.DELIVERING ||
        orderStatus === OrderStatus.DELIVERED ||
        orderStatus === OrderStatus.CANCELLED;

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
        if (!isPageMode || !isDirty) return;
        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [isDirty, isPageMode]);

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

    function resetDraftToAcknowledged() {
        setLocalCustomerName(acknowledged.customerName);
        setLocalOrderType(acknowledged.orderType);
        setLocalOrderDelivery(acknowledged.orderDelivery);
        setLocalSalesNote(acknowledged.salesNote ?? "");
        setLocalTotalAmount(acknowledged.totalAmount ?? "");
        setDirtyFields(CLEAN_BASIC_FIELDS);
        setPendingRemote(null);
        clearFeedback();
    }

    function cancelEditing() {
        if (isLoading) return;
        if (isPageMode) {
            if (isDirty) {
                setShowDiscardConfirm(true);
                return;
            }
            markClean();
            markPendingRestore(detailHref);
            router.push(detailHref, { scroll: false });
            return;
        }
        resetDraftToAcknowledged();
        setIsEditing(false);
    }

    function confirmDiscardPageChanges() {
        setShowDiscardConfirm(false);
        resetDraftToAcknowledged();
        markClean();
        markPendingRestore(detailHref);
        router.push(detailHref, { scroll: false });
    }

    async function handleUpdate() {
        clearFeedback();
        const trimmedName = localCustomerName.trim();
        if (trimmedName.length < 2 || trimmedName.length > 255) {
            setError("Tên khách hàng phải từ 2 đến 255 ký tự.");
            customerNameInputRef.current?.focus();
            return;
        }
        setIsLoading(true);

        const allowAmountChange = !isAmountLocked && dirtyFields.totalAmount;
        const allowTypeChange = !isOrderTypeLocked && dirtyFields.orderType;
        const allowDeliveryChange = !isOrderDeliveryLocked && dirtyFields.orderDelivery;
        const changes = {
            ...(dirtyFields.customerName ? { customerName: trimmedName } : {}),
            ...(allowTypeChange ? { orderType: localOrderType } : {}),
            ...(allowDeliveryChange ? { orderDelivery: localOrderDelivery } : {}),
            ...(dirtyFields.salesNote ? { salesNote: normalizeNote(localSalesNote) } : {}),
            ...(allowAmountChange ? { totalAmount: localTotalAmount || null } : {}),
        };
        const expected = {
            ...(dirtyFields.customerName ? { customerName: acknowledged.customerName } : {}),
            ...(allowTypeChange ? { orderType: acknowledged.orderType } : {}),
            ...(allowDeliveryChange ? { orderDelivery: acknowledged.orderDelivery } : {}),
            ...(dirtyFields.salesNote ? { salesNote: acknowledged.salesNote } : {}),
            ...(allowAmountChange ? { totalAmount: acknowledged.totalAmount } : {}),
        };

        try {
            const result = await updateBasicInfoCommand({ orderId, version: currentVersion, expected, ...changes });
            if (result.success) {
                setCurrentVersion(result.data.version);
                setAcknowledged({
                    customerName: trimmedName,
                    orderType: localOrderType,
                    orderDelivery: localOrderDelivery,
                    salesNote: normalizeNote(localSalesNote),
                    totalAmount: isAmountLocked ? acknowledged.totalAmount : (localTotalAmount || null),
                });
                setDirtyFields(CLEAN_BASIC_FIELDS);
                setPendingRemote(null);
                clearFeedback();
                markClean();
                if (isPageMode) {
                    markPendingRestore(detailHref);
                    router.replace(detailHref, { scroll: false });
                    router.refresh();
                } else {
                    setIsEditing(false);
                    refresh();
                }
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

    const formBody = (
        <div className={styles.form}>
            {/* Số chứng từ */}
            <div className={styles.fieldGroup}>
                <label className={styles.label} htmlFor="edit-order-code">
                    <span>Số chứng từ</span>
                    <span className={styles.readOnlyTag}>Chỉ đọc</span>
                </label>
                <input
                    id="edit-order-code"
                    type="text"
                    value={localOrderCode}
                    readOnly
                    disabled
                    className={`${styles.input} ${styles.disabledInput}`}
                />
            </div>

            {/* Tên khách hàng */}
            <div className={styles.fieldGroup}>
                <label className={styles.label} htmlFor="edit-customer-name">
                    <span>
                        Tên khách hàng <span className={styles.requiredStar}>*</span>
                    </span>
                </label>
                <input
                    ref={customerNameInputRef}
                    id="edit-customer-name"
                    type="text"
                    value={localCustomerName}
                    onChange={(e) => {
                        const value = e.target.value;
                        setLocalCustomerName(value);
                        setDirtyFields((current) => ({
                            ...current,
                            customerName: value.trim() !== acknowledged.customerName,
                        }));
                    }}
                    placeholder="Nhập tên khách hàng"
                    minLength={2}
                    maxLength={255}
                    required
                    className={styles.input}
                />
            </div>

            {/* Grid: Loại đơn hàng & Phương thức nhận hàng */}
            <div className={styles.gridRow}>
                {/* Loại đơn hàng */}
                <div className={styles.fieldGroup}>
                    <label className={styles.label} htmlFor="edit-order-type">
                        <span>Loại đơn hàng</span>
                        {isOrderTypeLocked && <span className={styles.readOnlyTag}>Đã khóa</span>}
                    </label>
                    <select
                        id="edit-order-type"
                        value={localOrderType}
                        disabled={isOrderTypeLocked}
                        onChange={(e) => {
                            const value = e.target.value as OrderType;
                            setLocalOrderType(value);
                            setDirtyFields((current) => ({ ...current, orderType: value !== acknowledged.orderType }));
                        }}
                        className={`${styles.select} ${isOrderTypeLocked ? styles.disabledInput : ""}`}
                    >
                        <option value="NORMAL4">{ORDER_TYPE_DETAIL_LABELS.NORMAL4}</option>
                        <option value="NORMAL6">{ORDER_TYPE_DETAIL_LABELS.NORMAL6}</option>
                        <option value="NORMAL8">{ORDER_TYPE_DETAIL_LABELS.NORMAL8}</option>
                        <option value="URGENT">{ORDER_TYPE_DETAIL_LABELS.URGENT}</option>
                    </select>
                </div>

                {/* Phương thức nhận hàng */}
                <div className={styles.fieldGroup}>
                    <label className={styles.label} htmlFor="edit-order-delivery">
                        <span>Phương thức nhận hàng</span>
                        {isOrderDeliveryLocked && <span className={styles.readOnlyTag}>Đã khóa</span>}
                    </label>
                    <select
                        id="edit-order-delivery"
                        value={localOrderDelivery}
                        disabled={isOrderDeliveryLocked}
                        onChange={(e) => {
                            const value = e.target.value as OrderDelivery;
                            setLocalOrderDelivery(value);
                            setDirtyFields((current) => ({ ...current, orderDelivery: value !== acknowledged.orderDelivery }));
                        }}
                        className={`${styles.select} ${isOrderDeliveryLocked ? styles.disabledInput : ""}`}
                    >
                        <option value="DELIVERY">{ORDER_DELIVERY_LABELS.DELIVERY}</option>
                        <option value="SELF_PICKUP">{ORDER_DELIVERY_LABELS.SELF_PICKUP}</option>
                    </select>
                </div>
            </div>

            {/* Ghi chú bán hàng */}
            <div className={styles.fieldGroup}>
                <label className={styles.label} htmlFor="edit-sales-note">
                    <span>Ghi chú bán hàng</span>
                </label>
                <textarea
                    id="edit-sales-note"
                    value={localSalesNote}
                    onChange={(e) => {
                        const value = e.target.value;
                        setLocalSalesNote(value);
                        setDirtyFields((current) => ({
                            ...current,
                            salesNote: normalizeNote(value) !== acknowledged.salesNote,
                        }));
                    }}
                    placeholder="Nhập ghi chú của Sales (nếu có)..."
                    rows={3}
                    maxLength={1000}
                    className={styles.textarea}
                />
            </div>

            {/* Số tiền cần thanh toán — ẩn với đơn bù/đổi (KN) */}
            {!isComplaintChild && (
            <div className={styles.fieldGroup}>
                <label className={styles.label} htmlFor="edit-total-amount">
                    <span>
                        Số tiền cần thanh toán (VND) — Không bắt buộc
                    </span>
                </label>
                <input
                    id="edit-total-amount"
                    value={localTotalAmount}
                    inputMode="numeric"
                    maxLength={13}
                    onChange={(event) => {
                        if (isAmountLocked) return;
                        const value = event.target.value.replace(/\D/g, "").slice(0, 13);
                        setLocalTotalAmount(value);
                        setDirtyFields((current) => ({
                            ...current,
                            totalAmount: (value || null) !== acknowledged.totalAmount,
                        }));
                    }}
                    placeholder="0"
                    disabled={isAmountLocked}
                    className={`${styles.input} ${isAmountLocked ? styles.disabledInput : ""}`}
                />
                {localTotalAmount ? (
                    <div className={styles.amountPreview}>
                        <span>Tương đương:</span>
                        <strong>{new Intl.NumberFormat("vi-VN").format(Number(localTotalAmount))} ₫</strong>
                    </div>
                ) : null}
                {!localTotalAmount && !isAmountLocked ? (
                    <small>Chưa đặt. Có thể bổ sung số tiền sau.</small>
                ) : null}
                {isAmountLocked && (
                    <div className={styles.lockedNotice}>
                        <AlertCircle size={15} />
                        <span>Không thể sửa số tiền khi đơn đã hủy, đang chờ duyệt hoặc đã thanh toán.</span>
                    </div>
                )}
            </div>
            )}

            {/* Nút lưu và hủy */}
            <div className={isPageMode ? styles.pageFooter : styles.buttonGroup}>
                <button
                    type="button"
                    className={styles.cancelButton}
                    onClick={cancelEditing}
                    disabled={isLoading}
                >
                    Hủy
                </button>
                <button
                    type="button"
                    className={styles.saveButton}
                    onClick={handleUpdate}
                    disabled={isLoading || !isDirty || pendingRemote !== null}
                >
                    {isLoading ? (
                        <Loading variant="inline" size="sm" label="Đang lưu..." />
                    ) : (
                        <>
                            <Save size={16} />
                            <span>Lưu thay đổi</span>
                        </>
                    )}
                </button>
            </div>
        </div>
    );

    return (
        <div>
            <ActionFeedback value={feedback} onDismiss={clearFeedback} />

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

            {showDiscardConfirm && (
                <ConfirmDialog
                    isOpen
                    variant="warning"
                    title="Bỏ thay đổi?"
                    description="Dữ liệu vừa sửa chưa được lưu."
                    confirmText="Bỏ thay đổi"
                    cancelText="Ở lại"
                    onConfirm={confirmDiscardPageChanges}
                    onCancel={() => setShowDiscardConfirm(false)}
                />
            )}

            {isPageMode ? (
                formBody
            ) : isEditing ? (
                <Modal
                    isOpen={isEditing}
                    onClose={cancelEditing}
                    closeOnBackdropClick={!isLoading && !isDirty}
                    showCloseButton={!isLoading}
                    title={
                        <div className={styles.modalHeaderTitle}>
                            <div className={styles.titleIcon}>
                                <Pencil size={18} />
                            </div>
                            <span>Chỉnh sửa thông tin cơ bản</span>
                            {isDirty && (
                                <span className={styles.dirtyBadge}>• Có thay đổi chưa lưu</span>
                            )}
                        </div>
                    }
                    subtitle={
                        <span className={styles.modalSubtitleText}>
                            Mã đơn hàng: <strong className={styles.orderCodeBadge}>{localOrderCode}</strong>
                        </span>
                    }
                    size="md"
                >
                    {formBody}
                </Modal>
            ) : (
                <button style={editButton} onClick={() => { setIsEditing(true); clearFeedback(); }}>
                    <Pencil size={16} />
                    <p>Chỉnh sửa</p>
                </button>
            )}
        </div>
    );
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
};
