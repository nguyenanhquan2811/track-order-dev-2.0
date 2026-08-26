"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
    transitionOrderStatusCommand,
    updateDeliveryFromPanelCommand,
    updatePaymentCommand,
} from "@/modules/orders/actions";
import { OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS, PAYMENT_COLORS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import styles from "@/shared/components/order/orderDetail.module.css";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import PhotoUploadSection, { ViewImageMulti, type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import Loading from "@/shared/components/Loading";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import {
    OrderRealtimeConflictDialog,
} from "@/shared/components/order/OrderRealtimeConflictDialog";
// 
interface Shipper {
    id: number;
    name: string;
    phone_number: string;
}

// 
interface ActionPanelProps {
    orderId: number;
    version: number;
    createById: number;
    currentStatus: OrderStatus;
    currentPaymentStatus: PaymentStatus;
    allowedTransitions: OrderStatus[];
    shippers: Shipper[];
    // Thông tin vận chuyển hiện tại để điền mặc định vào form của điều phối
    initialAddress?: string | null;
    initialVehicle?: string | null;
    initialShipperId?: number | null;
    initialDispatchNote?: string | null;
    photos?: OrderPhotoView[];
    actorId: number;
    permissions: string[];
}

interface DeliverySnapshot {
    deliveryAddress: string | null;
    vehicleInfo: string | null;
    deliveryPersonId: number | null;
    dispatchNote: string | null;
}

interface DeliveryDirtyFields {
    deliveryAddress: boolean;
    vehicleInfo: boolean;
    deliveryPersonId: boolean;
    dispatchNote: boolean;
}

type PendingConflict =
    | { scope: "delivery"; snapshot: DeliverySnapshot }
    | { scope: "payment"; snapshot: PaymentStatus }
    | { scope: "status"; snapshot: OrderStatus };

const CLEAN_DELIVERY_FIELDS: DeliveryDirtyFields = {
    deliveryAddress: false,
    vehicleInfo: false,
    deliveryPersonId: false,
    dispatchNote: false,
};

function normalizeText(value: string | null | undefined): string | null {
    return value?.trim() || null;
}

function deliverySnapshotEquals(left: DeliverySnapshot, right: DeliverySnapshot): boolean {
    return left.deliveryAddress === right.deliveryAddress &&
        left.vehicleInfo === right.vehicleInfo &&
        left.deliveryPersonId === right.deliveryPersonId &&
        left.dispatchNote === right.dispatchNote;
}

// 
export default function OrderActionPanel({
    orderId,
    version,
    createById,
    currentStatus,
    currentPaymentStatus,
    allowedTransitions,
    shippers,

    initialAddress,
    initialVehicle,
    initialShipperId,
    initialDispatchNote,
    photos,
    actorId,
    permissions,
}: ActionPanelProps) {
    const router = useRouter();
    const refresh = useCallback(() => router.refresh(), [router]);
    const [note, setNote] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [currentVersion, setCurrentVersion] = useState(version);
    const { markDirty, markClean } = useDirtyGuard(refresh);

    // Trạng thái cho form điều phối
    const hasCoordinatorPermission = hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_INFOR) &&
        hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS);
    const canAssignDriver = hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY);

    // State
    const [deliveryAddress, setDeliveryAddress] = useState(initialAddress || "");
    const [vehicleInfo, setVehicleInfo] = useState(initialVehicle || "");
    const [deliveryPersonId, setDeliveryPersonId] = useState<string>(initialShipperId ? String(initialShipperId) : "");
    const [dispatchNote, setDispatchNote] = useState(initialDispatchNote || "");
    const initialDeliverySnapshot: DeliverySnapshot = {
        deliveryAddress: normalizeText(initialAddress),
        vehicleInfo: normalizeText(initialVehicle),
        deliveryPersonId: initialShipperId ?? null,
        dispatchNote: normalizeText(initialDispatchNote),
    };
    const [deliveryAcknowledged, setDeliveryAcknowledged] = useState(initialDeliverySnapshot);
    const [deliveryDirtyFields, setDeliveryDirtyFields] = useState<DeliveryDirtyFields>(CLEAN_DELIVERY_FIELDS);


    // Trạng thái cho cập nhật payment (chỉ Sales hoặc Admin có quyền cập nhật payment)
    const hasUpdatePaymentPermission = hasPermission(permissions, PERMISSIONS.PAYMENT.UPDATE);
    // Kế toán có quyền duyệt thanh toán
    const hasApprovePaymentPermission = hasPermission(permissions, PERMISSIONS.PAYMENT.APPROVE);
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(currentPaymentStatus);
    const [approvalNote, setApprovalNote] = useState("");
    const [paymentAcknowledged, setPaymentAcknowledged] = useState(currentPaymentStatus);
    const [statusAcknowledged, setStatusAcknowledged] = useState(currentStatus);
    const [pendingConflicts, setPendingConflicts] = useState<PendingConflict[]>([]);
    const lastServerSnapshotRef = useRef({
        delivery: initialDeliverySnapshot,
        payment: currentPaymentStatus,
        status: currentStatus,
    });

    const deliveryIsDirty = Object.values(deliveryDirtyFields).some(Boolean);
    const paymentIsDirty = paymentStatus !== paymentAcknowledged || approvalNote.trim().length > 0;
    const statusIsDirty = note.trim().length > 0;
    const anyDirty = deliveryIsDirty || paymentIsDirty || statusIsDirty;

    useEffect(() => {
        if (anyDirty) markDirty();
        else markClean();
    }, [anyDirty, markClean, markDirty]);

    useEffect(() => {
        const nextDelivery: DeliverySnapshot = {
            deliveryAddress: normalizeText(initialAddress),
            vehicleInfo: normalizeText(initialVehicle),
            deliveryPersonId: initialShipperId ?? null,
            dispatchNote: normalizeText(initialDispatchNote),
        };
        const timer = window.setTimeout(() => {
            setCurrentVersion((current) => Math.max(current, version));
            const previous = lastServerSnapshotRef.current;
            const incoming: PendingConflict[] = [];

            if (!deliverySnapshotEquals(previous.delivery, nextDelivery)) {
                if (deliveryIsDirty) {
                    incoming.push({ scope: "delivery", snapshot: nextDelivery });
                } else {
                    setDeliveryAddress(nextDelivery.deliveryAddress ?? "");
                    setVehicleInfo(nextDelivery.vehicleInfo ?? "");
                    setDeliveryPersonId(nextDelivery.deliveryPersonId === null ? "" : String(nextDelivery.deliveryPersonId));
                    setDispatchNote(nextDelivery.dispatchNote ?? "");
                    setDeliveryAcknowledged(nextDelivery);
                }
            }
            if (previous.payment !== currentPaymentStatus) {
                if (paymentIsDirty) incoming.push({ scope: "payment", snapshot: currentPaymentStatus });
                else {
                    setPaymentStatus(currentPaymentStatus);
                    setPaymentAcknowledged(currentPaymentStatus);
                    setApprovalNote("");
                }
            }
            if (previous.status !== currentStatus) {
                if (statusIsDirty) incoming.push({ scope: "status", snapshot: currentStatus });
                else setStatusAcknowledged(currentStatus);
            }

            if (incoming.length > 0) {
                setPendingConflicts((current) => {
                    const scopes = new Set(incoming.map((item) => item.scope));
                    return [...current.filter((item) => !scopes.has(item.scope)), ...incoming];
                });
            }
            lastServerSnapshotRef.current = {
                delivery: nextDelivery,
                payment: currentPaymentStatus,
                status: currentStatus,
            };
        }, 0);
        return () => window.clearTimeout(timer);
    }, [
        currentPaymentStatus,
        currentStatus,
        deliveryIsDirty,
        initialAddress,
        initialDispatchNote,
        initialShipperId,
        initialVehicle,
        paymentIsDirty,
        statusIsDirty,
        version,
    ]);


    useEffect(() => {
        if (!feedback) return;
        const timer = window.setTimeout(() => setFeedback(null), 5000);
        return () => window.clearTimeout(timer);
    }, [feedback]);


    function removeActiveConflict() {
        setPendingConflicts((current) => current.slice(1));
    }

    function acceptRemoteChange() {
        const conflict = pendingConflicts[0];
        if (!conflict) return;
        if (conflict.scope === "delivery") {
            setDeliveryAddress(conflict.snapshot.deliveryAddress ?? "");
            setVehicleInfo(conflict.snapshot.vehicleInfo ?? "");
            setDeliveryPersonId(conflict.snapshot.deliveryPersonId === null ? "" : String(conflict.snapshot.deliveryPersonId));
            setDispatchNote(conflict.snapshot.dispatchNote ?? "");
            setDeliveryAcknowledged(conflict.snapshot);
            setDeliveryDirtyFields(CLEAN_DELIVERY_FIELDS);
            setPendingConflicts((current) => current.filter((item) => item.scope !== "delivery"));
        } else if (conflict.scope === "payment") {
            setPaymentStatus(conflict.snapshot);
            setPaymentAcknowledged(conflict.snapshot);
            setApprovalNote("");
        } else {
            setStatusAcknowledged(conflict.snapshot);
            setNote("");
        }
        removeActiveConflict();
    }

    function continueEditing() {
        const conflict = pendingConflicts[0];
        if (!conflict) return;
        if (conflict.scope === "delivery") {
            const nextDraft = {
                deliveryAddress: deliveryDirtyFields.deliveryAddress
                    ? normalizeText(deliveryAddress)
                    : conflict.snapshot.deliveryAddress,
                vehicleInfo: deliveryDirtyFields.vehicleInfo
                    ? normalizeText(vehicleInfo)
                    : conflict.snapshot.vehicleInfo,
                deliveryPersonId: deliveryDirtyFields.deliveryPersonId
                    ? (deliveryPersonId ? Number(deliveryPersonId) : null)
                    : conflict.snapshot.deliveryPersonId,
                dispatchNote: deliveryDirtyFields.dispatchNote
                    ? normalizeText(dispatchNote)
                    : conflict.snapshot.dispatchNote,
            };
            setDeliveryAddress(nextDraft.deliveryAddress ?? "");
            setVehicleInfo(nextDraft.vehicleInfo ?? "");
            setDeliveryPersonId(nextDraft.deliveryPersonId === null ? "" : String(nextDraft.deliveryPersonId));
            setDispatchNote(nextDraft.dispatchNote ?? "");
            setDeliveryAcknowledged(conflict.snapshot);
            setDeliveryDirtyFields({
                deliveryAddress: nextDraft.deliveryAddress !== conflict.snapshot.deliveryAddress,
                vehicleInfo: nextDraft.vehicleInfo !== conflict.snapshot.vehicleInfo,
                deliveryPersonId: nextDraft.deliveryPersonId !== conflict.snapshot.deliveryPersonId,
                dispatchNote: nextDraft.dispatchNote !== conflict.snapshot.dispatchNote,
            });
        } else if (conflict.scope === "payment") {
            setPaymentAcknowledged(conflict.snapshot);
        } else {
            setStatusAcknowledged(conflict.snapshot);
        }
        removeActiveConflict();
    }

    async function handleSaveDelivery() {
        if (!deliveryIsDirty) {
            setFeedback({ type: "success", text: "Không có thông tin vận chuyển cần lưu." });
            return;
        }
        setFeedback(null);
        setIsSubmitting(true);
        try {
            const changes = {
                ...(deliveryDirtyFields.deliveryAddress ? { deliveryAddress: normalizeText(deliveryAddress) } : {}),
                ...(deliveryDirtyFields.vehicleInfo ? { vehicleInfo: normalizeText(vehicleInfo) } : {}),
                ...(deliveryDirtyFields.deliveryPersonId
                    ? { deliveryPersonId: deliveryPersonId ? Number(deliveryPersonId) : null }
                    : {}),
                ...(deliveryDirtyFields.dispatchNote ? { dispatchNote: normalizeText(dispatchNote) } : {}),
            };
            const expected = {
                ...(deliveryDirtyFields.deliveryAddress ? { deliveryAddress: deliveryAcknowledged.deliveryAddress } : {}),
                ...(deliveryDirtyFields.vehicleInfo ? { vehicleInfo: deliveryAcknowledged.vehicleInfo } : {}),
                ...(deliveryDirtyFields.deliveryPersonId ? { deliveryPersonId: deliveryAcknowledged.deliveryPersonId } : {}),
                ...(deliveryDirtyFields.dispatchNote ? { dispatchNote: deliveryAcknowledged.dispatchNote } : {}),
            };
            const result = await updateDeliveryFromPanelCommand({
                orderId,
                version: currentVersion,
                expected,
                ...changes,
            });
            setCurrentVersion(result.version);
            setDeliveryAcknowledged({
                deliveryAddress: normalizeText(deliveryAddress),
                vehicleInfo: normalizeText(vehicleInfo),
                deliveryPersonId: deliveryPersonId ? Number(deliveryPersonId) : null,
                dispatchNote: normalizeText(dispatchNote),
            });
            setDeliveryDirtyFields(CLEAN_DELIVERY_FIELDS);
            setFeedback({ type: "success", text: "Cập nhật thông tin vận chuyển thành công." });
            refresh();
        } catch (err) {
            console.error(err);
            setFeedback({
                type: "error",
                text: err instanceof Error ? err.message : "Không thể cập nhật thông tin vận chuyển.",
            });
            refresh();
        } finally {
            setIsSubmitting(false);
        }
    }

    async function handleSavePayment(toPayment = paymentStatus, paymentNote = approvalNote) {
        setFeedback(null);
        setIsSubmitting(true);
        setPaymentStatus(toPayment);
        try {
            const result = await updatePaymentCommand({
                orderId,
                version: currentVersion,
                expectedPaymentStatus: paymentAcknowledged,
                toPayment,
                note: paymentNote.trim() || undefined,
            });
            setCurrentVersion(result.version);
            setPaymentAcknowledged(toPayment);
            setApprovalNote("");
            setPendingConflicts((current) => current.filter((item) => item.scope !== "payment"));
            setFeedback({ type: "success", text: "Cập nhật thanh toán thành công." });
            refresh();
        } catch (err) {
            console.error(err);
            setFeedback({
                type: "error",
                text: err instanceof Error ? err.message : "Không thể cập nhật thanh toán.",
            });
            refresh();
        } finally {
            setIsSubmitting(false);
        }
    }

    async function handleTransition(toStatus: OrderStatus) {
        setFeedback(null);
        setIsSubmitting(true);
        try {
            const result = await transitionOrderStatusCommand({
                orderId,
                version: currentVersion,
                expectedOrderStatus: statusAcknowledged,
                toStatus,
                note: note.trim() || undefined,
            });
            setCurrentVersion(result.version);
            setStatusAcknowledged(toStatus);
            setNote("");
            setPendingConflicts((current) => current.filter((item) => item.scope !== "status"));
            setFeedback({ type: "success", text: "Cập nhật trạng thái đơn hàng thành công." });
            refresh();
        } catch (err) {
            console.error(err);
            setFeedback({
                type: "error",
                text: err instanceof Error ? err.message : "Không thể cập nhật trạng thái đơn hàng.",
            });
            refresh();
        } finally {
            setIsSubmitting(false);
        }
    }

    // Nếu đơn hàng đã ở trạng thái Đã giao (DELIVERED) hoặc Hủy (CANCELLED) và tài khoản không có các phân quyền đặc biệt thì không hiển thị gì cả
    if (allowedTransitions.length === 0 && !hasUpdatePaymentPermission && !hasCoordinatorPermission && !hasApprovePaymentPermission) {
        return (
            <div className={styles.actionForm}>
                <h3 className={styles.cardTitle}>Hành động</h3>
                <p style={{ color: "var(--color-muted)", fontSize: "0.9rem" }}>
                    Tài khoản của bạn không có hành động nào khả dụng cho đơn hàng ở trạng thái này.
                </p>
            </div>
        );
    }

    return (
        <div>
            {pendingConflicts[0] && (
                <OrderRealtimeConflictDialog
                    scope={pendingConflicts[0].scope}
                    onAcceptRemote={acceptRemoteChange}
                    onContinueEditing={continueEditing}
                />
            )}
            {/* display Loading khi submitting */}
            {isSubmitting &&
                <Loading />
            }
            <h3 className={styles.cardTitle}>Xử lý đơn hàng</h3>
            <div className={styles.actionForm}>

                {/* auto hide when no error or after 5s */}
                {feedback && (
                    <div
                        className={feedback.type === "success" ? styles.successText : styles.errorText}
                        role={feedback.type === "error" ? "alert" : "status"}
                    >
                        {feedback.type === "success" ? "✓" : "⚠"} {feedback.text}
                    </div>
                )}

                {/* Form điền thông tin vận chuyển với quyền UPDATE_INFOR + UPDATE_STATUS*/}
                {hasCoordinatorPermission &&
                    currentStatus !== OrderStatus.DELIVERED &&
                    currentStatus !== OrderStatus.CANCELLED && (
                        <div className={styles.subActionCard}>
                            {hasCoordinatorPermission &&
                                (<>
                                    <span style={{ fontSize: "0.85rem", fontWeight: "700", color: "var(--color-primary)" }}>
                                        THÔNG TIN ĐIỀU PHỐI VẬN CHUYỂN
                                    </span>
                                    <div className={styles.subInfoCard}>


                                        {/* địa chỉ giao hàng */}
                                        <div className={styles.field} style={{ gap: "0.25rem" }}>
                                            <label style={{ fontSize: "0.8rem", fontWeight: "600" }}>Địa chỉ giao hàng *</label>
                                            <input
                                                type="text"
                                                value={deliveryAddress}
                                                onChange={(e) => {
                                                    const value = e.target.value;
                                                    setDeliveryAddress(value);
                                                    setDeliveryDirtyFields((current) => ({
                                                        ...current,
                                                        deliveryAddress: normalizeText(value) !== deliveryAcknowledged.deliveryAddress,
                                                    }));
                                                }}
                                                placeholder="Nhập địa chỉ nhận hàng chi tiết"
                                                className={styles.input}
                                                style={{ padding: "0.4rem 0.5rem" }}
                                                disabled={isSubmitting}
                                            />
                                        </div>

                                        {/* đổi tài xế */}
                                        <div>
                                            {/* <div className={styles.gridInfo} style={{ gap: "0.75rem" }}> */}
                                            <div className={styles.field} style={{ gap: "0.25rem" }}>
                                                <label style={{ fontSize: "0.8rem", fontWeight: "600" }}>Chọn Shipper *</label>
                                                <select
                                                    value={deliveryPersonId}
                                                    onChange={(e) => {
                                                        const value = e.target.value;
                                                        setDeliveryPersonId(value);
                                                        setDeliveryDirtyFields((current) => ({
                                                            ...current,
                                                            deliveryPersonId: (value ? Number(value) : null) !== deliveryAcknowledged.deliveryPersonId,
                                                        }));
                                                    }}
                                                    className={styles.select}
                                                    style={{ padding: "0.4rem 0.5rem" }}
                                                    disabled={isSubmitting || !canAssignDriver}
                                                >
                                                    <option value={""} key={""} style={{ fontStyle: "italic", color: "var(--color-muted)" }}>-- Chưa gán --</option>
                                                    {shippers.map((s) => (
                                                        <option key={s.id} value={s.id}>
                                                            {s.name} - {s.phone_number}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>

                                        {/* thông tin xe */}
                                        <div className={styles.field} style={{ gap: "0.25rem" }}>
                                            <label style={{ fontSize: "0.8rem", fontWeight: "600" }}>Thông tin xe *</label>
                                            <input
                                                type="text"
                                                value={vehicleInfo}
                                                onChange={(e) => {
                                                    const value = e.target.value;
                                                    setVehicleInfo(value);
                                                    setDeliveryDirtyFields((current) => ({
                                                        ...current,
                                                        vehicleInfo: normalizeText(value) !== deliveryAcknowledged.vehicleInfo,
                                                    }));
                                                }}
                                                placeholder="Biển số xe / Loại xe"
                                                className={styles.input}
                                                style={{ padding: "0.4rem 0.5rem" }}
                                                disabled={isSubmitting}
                                            />
                                        </div>
                                        {/* </div> */}

                                        <div className={styles.field} style={{ gap: "0.25rem" }}>
                                            <label style={{ fontSize: "0.8rem", fontWeight: "600" }}>Ghi chú điều phối</label>
                                            <input
                                                type="text"
                                                value={dispatchNote}
                                                onChange={(e) => {
                                                    const value = e.target.value;
                                                    setDispatchNote(value);
                                                    setDeliveryDirtyFields((current) => ({
                                                        ...current,
                                                        dispatchNote: normalizeText(value) !== deliveryAcknowledged.dispatchNote,
                                                    }));
                                                }}
                                                placeholder="Ghi chú thêm cho shipper..."
                                                className={styles.input}
                                                style={{ padding: "0.4rem 0.5rem" }}
                                                disabled={isSubmitting}
                                            />
                                        </div>
                                    </div>
                                </>)}
                            {/* Nếu Điều phối muốn lưu thông tin vận chuyển mà KHÔNG đổi trạng thái ngay, kèm loading button */}
                            <button
                                type="button"
                                onClick={handleSaveDelivery}
                                className={styles.actionBtn}
                                style={{ backgroundColor: "var(--color-primary)", width: "fit-content", margin: "0 auto" }}
                                disabled={isSubmitting || !deliveryIsDirty || pendingConflicts.some((item) => item.scope === "delivery")}
                            >
                                Lưu thông tin vận chuyển
                            </button>
                        </div>
                    )
                }

                {/* Cập nhật thanh toán (Sales có payment:update HOẶC Kế toán có payment:approve) */}
                {(hasUpdatePaymentPermission || hasApprovePaymentPermission) &&
                    currentStatus !== OrderStatus.CANCELLED && (
                        <div className={styles.subActionCard}>
                            <label className={styles.label}>Cập nhật trạng thái thanh toán:</label>

                            {/* === Sales/Admin: dropdown cập nhật payment === */}
                            {hasUpdatePaymentPermission && (paymentIsDirty || currentPaymentStatus !== PaymentStatus.PAID) && createById === actorId ? (
                                <>
                                    <select
                                        value={paymentStatus}
                                        onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                                        className={styles.select}
                                        disabled={isSubmitting}
                                    >
                                        {Object.entries(PAYMENT_LABELS).map(([key, value]) => {
                                            if (key === "PAID") return null;
                                            return <option key={key} value={key} style={{ color: PAYMENT_COLORS[key as PaymentStatus] }}>{value}</option>
                                        })}
                                        {/* Chỉ hiện PAID cho người có quyền payment:approve (Admin) */}
                                        {hasApprovePaymentPermission && (
                                            <option value="PAID" style={{ color: PAYMENT_COLORS.PAID }}>{PAYMENT_LABELS.PAID}</option>
                                        )}
                                    </select>

                                    {/* upload ảnh khi chọn AWAIT_APPROVAL hoặc PAID */}
                                    {(paymentStatus === "PAID" || paymentStatus === "AWAIT_APPROVAL") && (
                                        <div className={styles.field} style={{ gap: "0.25rem" }}>
                                            <PhotoUploadSection
                                                orderId={orderId}
                                                photoType={PhotoType.CONFIRM_RECEIPT_PAYMENT}
                                                label="Ảnh thanh toán"
                                                existingPhotos={photos?.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT)}
                                            />
                                        </div>
                                    )}

                                    {/* Nút lưu trạng thái thanh toán */}
                                    <button
                                        type="button"
                                        onClick={() => handleSavePayment()}
                                        className={styles.actionBtn}
                                        style={{ backgroundColor: "var(--color-primary)", width: "fit-content", margin: "0 auto" }}
                                        disabled={isSubmitting || paymentStatus === paymentAcknowledged || pendingConflicts.some((item) => item.scope === "payment")}
                                    >
                                        Lưu trạng thái thanh toán
                                    </button>
                                </>
                            ) : (
                                // Đã thanh toán: khoá section 
                                currentPaymentStatus === PaymentStatus.PAID && (hasUpdatePaymentPermission || hasApprovePaymentPermission) ? (
                                    <div style={{
                                        padding: "0.75rem",
                                        borderRadius: "8px",
                                        backgroundColor: "var(--color-success-bg, #E8F5E9)",
                                        border: "1px solid var(--color-success, #81C784)",
                                        fontSize: "0.85rem",
                                        color: "var(--color-success-text, #1B5E20)",
                                        fontWeight: 600,
                                        textAlign: "center"
                                    }}>
                                        ✅ Đơn hàng đã được xác nhận thanh toán thành công.
                                    </div>
                                ) : (
                                    // Đơn hàng chưa thanh toán nhưng không có quyền cập nhật hoặc không phải là người tạo đơn (trừ người có quyền payment:approve)
                                    !(hasApprovePaymentPermission && currentPaymentStatus === PaymentStatus.AWAIT_APPROVAL) && (
                                        <div style={{
                                            padding: "0.75rem",
                                            borderRadius: "8px",
                                            backgroundColor: "var(--color-error-bg, #FFEBEE)",
                                            border: "1px solid var(--color-error, #E57373)",
                                            fontSize: "0.85rem",
                                            color: "var(--color-error-text, #C62828)",
                                            fontWeight: 600,
                                            textAlign: "center"
                                        }}>
                                            ⛔ Bạn chưa thể cập nhật trạng thái thanh toán.
                                        </div>
                                    )
                                )
                            )}

                            {/* === Kế toán: Hiển nút Duyệt / Từ chối khi đơn đang AWAIT_APPROVAL === */}
                            {hasApprovePaymentPermission && currentPaymentStatus === PaymentStatus.AWAIT_APPROVAL && (
                                <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                                    <div style={{
                                        padding: "0.75rem",
                                        borderRadius: "8px",
                                        backgroundColor: "var(--color-warning-bg, #FFF8E1)",
                                        border: "1px solid var(--color-warning, #FFA726)",
                                        fontSize: "0.85rem",
                                        color: "var(--color-warning-text, #E65100)",
                                        fontWeight: 600,
                                    }}>
                                        ⏳ Đơn hàng đang chờ duyệt thanh toán
                                    </div>

                                    {/* Ảnh thanh toán (nếu có) */}
                                    {/* nếu vừa có quyền payment update(và sở hữu đơn) vừa có payment approve thì k hiển thị ảnh, vì bên payment update đã có ảnh hiển thị rồi. */}
                                    {(hasApprovePaymentPermission && createById !== actorId)
                                        && (
                                            <div className={styles.field} style={{ gap: "0.25rem" }}>
                                                <label style={{ fontSize: "0.8rem", fontWeight: "600" }}>Ảnh thanh toán:</label>
                                                {(photos?.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) || []).length > 0 ? (

                                                    <ViewImageMulti
                                                        filePaths={photos?.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT).map((photo) => photo.filePath) || []}
                                                        photoIds={photos?.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT).map((photo) => photo.id) || []}
                                                        deletePermission={false}
                                                    />
                                                ) : (
                                                    <div style={{ color: "var(--color-muted)", fontSize: "0.9rem", marginTop: "0.5rem" }}>
                                                        Chưa có hình ảnh thanh toán cho đơn hàng này.
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    }

                                    {/* Ghi chú duyệt/từ chối */}
                                    <div className={styles.field} style={{ gap: "0.25rem" }}>
                                        <label style={{ fontSize: "0.8rem", fontWeight: "600" }}>Ghi chú duyệt:</label>
                                        <textarea
                                            value={approvalNote}
                                            onChange={(e) => setApprovalNote(e.target.value)}
                                            placeholder="Nhập ghi chú duyệt hoặc lý do từ chối..."
                                            className={styles.textarea}
                                            style={{ minHeight: "60px", fontSize: "0.85rem" }}
                                            disabled={isSubmitting}
                                        />
                                    </div>

                                    {/* NUT DUYỆT/TỪ CHỐI */}
                                    <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center" }}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setPaymentStatus(PaymentStatus.PAID);
                                                void handleSavePayment(PaymentStatus.PAID, approvalNote);
                                            }}
                                            className={styles.actionBtn}
                                            style={{
                                                backgroundColor: "var(--color-success)",
                                                color: "#fff",
                                                width: "fit-content",
                                            }}
                                            disabled={isSubmitting || pendingConflicts.some((item) => item.scope === "payment")}
                                        >
                                            ✅ Duyệt thanh toán
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const newNote = approvalNote || "Kế toán từ chối duyệt thanh toán";
                                                setPaymentStatus(PaymentStatus.NOT_CONFIRMED);
                                                void handleSavePayment(PaymentStatus.NOT_CONFIRMED, newNote);
                                            }}
                                            className={styles.actionBtn}
                                            style={{
                                                backgroundColor: "var(--color-danger)",
                                                color: "#fff",
                                                width: "fit-content",
                                            }}
                                            disabled={isSubmitting || pendingConflicts.some((item) => item.scope === "payment")}
                                        >
                                            ❌ Từ chối
                                        </button>
                                    </div>
                                </div>
                            )}

                        </div>
                    )
                }

                {/* thay đổi trạng thái */}
                {hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS) && (allowedTransitions.length !== 0) && (
                    <div className={styles.subActionCard}>
                        {/*  ghi chu */}
                        <div className={styles.field}>
                            <label className={styles.label}>
                                Ghi chú cập nhật đơn hàng:<br />
                            </label>
                            <textarea
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder="Ghi chú thêm..."
                                className={styles.textarea}
                                style={{ minHeight: "100px", fontSize: "0.85rem" }}
                                disabled={isSubmitting}
                            />
                        </div>

                        {/* Các nút bấm kích hoạt trạng thái tiếp theo */}
                        <div className={styles.field}>
                            <label className={styles.label}>Hành động chuyển trạng thái:</label>

                            {deliveryIsDirty && (
                                <p style={{ color: "var(--color-warning-text, #9a6700)", fontSize: "0.85rem", margin: 0 }}>
                                    Hãy lưu thông tin vận chuyển trước khi chuyển trạng thái.
                                </p>
                            )}

                            <div className={styles.buttonGroup}>
                                {/* Hiển thị các nút bấm chuyển trạng thái tiếp theo, loading button */}
                                {allowedTransitions.map((status) => (
                                    <button
                                        key={status}
                                        type="button"
                                        onClick={() => handleTransition(status)}
                                        className={`${styles.actionBtn} ${isSubmitting ? styles.loading : ""}`}
                                        style={{
                                            backgroundColor: STATUS_COLORS[status],
                                            color: STATUS_TEXT_COLORS[status],
                                            border: `1px solid ${STATUS_TEXT_COLORS[status]}`
                                        }}
                                        disabled={isSubmitting || deliveryIsDirty || pendingConflicts.some((item) => item.scope === "status")}
                                    >
                                        {isSubmitting ? "Loading..." : STATUS_LABELS[status]}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
