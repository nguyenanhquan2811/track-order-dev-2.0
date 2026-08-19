"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
    assignDriverCommand,
    transitionOrderStatusCommand,
    updateDeliveryInfoCommand,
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
    const [note, setNote] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [currentVersion, setCurrentVersion] = useState(version);
    const { markDirty, markClean } = useDirtyGuard(() => router.refresh());

    // Trạng thái cho form điều phối
    const hasCoordinatorPermission = (hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_INFOR) && hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS));

    // State
    const [deliveryAddress, setDeliveryAddress] = useState(initialAddress || "");
    const [vehicleInfo, setVehicleInfo] = useState(initialVehicle || "");
    const [deliveryPersonId, setDeliveryPersonId] = useState<string>(initialShipperId ? String(initialShipperId) : "");
    const [dispatchNote, setDispatchNote] = useState(initialDispatchNote || "");


    // Trạng thái cho cập nhật payment (chỉ Sales hoặc Admin có quyền cập nhật payment)
    const hasUpdatePaymentPermission = hasPermission(permissions, PERMISSIONS.PAYMENT.UPDATE);
    // Kế toán có quyền duyệt thanh toán
    const hasApprovePaymentPermission = hasPermission(permissions, PERMISSIONS.PAYMENT.APPROVE);
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(currentPaymentStatus);
    const [approvalNote, setApprovalNote] = useState("");


    useEffect(() => {
        if (!message) return;
        const timer = window.setTimeout(() => setMessage(null), 5000);
        return () => window.clearTimeout(timer);
    }, [message]);


    // gửi update trạng thái đơn hàng về server
    async function handleTransition(toStatus: OrderStatus, overridePayment?: PaymentStatus, overrideNote?: string) {
        // Reset error state
        setMessage(null);
        // set trạng thái loading để tránh double submit
        setIsSubmitting(true);

        const finalNote = overrideNote !== undefined ? overrideNote : note;
        const finalPaymentStatus = overridePayment !== undefined ? overridePayment : paymentStatus;

        try {
            let nextVersion = currentVersion;

            if (hasCoordinatorPermission) {
                const nextAddress = deliveryAddress.trim() || null;
                const nextVehicle = vehicleInfo.trim() || null;
                const nextDispatchNote = dispatchNote.trim() || null;
                if (
                    nextAddress !== (initialAddress || null) ||
                    nextVehicle !== (initialVehicle || null) ||
                    nextDispatchNote !== (initialDispatchNote || null)
                ) {
                    const result = await updateDeliveryInfoCommand({
                        orderId,
                        version: nextVersion,
                        deliveryAddress: nextAddress,
                        vehicleInfo: nextVehicle,
                        dispatchNote: nextDispatchNote,
                        note: finalNote.trim() || undefined,
                    });
                    nextVersion = result.version;
                }

                const nextDriverId = deliveryPersonId ? Number(deliveryPersonId) : null;
                if (nextDriverId !== (initialShipperId ?? null)) {
                    const result = await assignDriverCommand({
                        orderId,
                        version: nextVersion,
                        driverIdOrNull: nextDriverId,
                        note: finalNote.trim() || undefined,
                    });
                    nextVersion = result.version;
                }
            }

            if ((hasUpdatePaymentPermission || hasApprovePaymentPermission) && finalPaymentStatus !== currentPaymentStatus) {
                const result = await updatePaymentCommand({
                    orderId,
                    version: nextVersion,
                    toPayment: finalPaymentStatus,
                    note: finalNote.trim() || undefined,
                });
                nextVersion = result.version;
            }

            if (toStatus !== currentStatus) {
                const result = await transitionOrderStatusCommand({
                    orderId,
                    version: nextVersion,
                    toStatus,
                    note: finalNote.trim() || undefined,
                });
                nextVersion = result.version;
            }

            setCurrentVersion(nextVersion);

            // Thành công: Xóa ghi chú cũ
            setNote("");
            setMessage("Thành công!");
            markClean();
            router.refresh();
        } catch (err) {
            // hiển thị lỗi
            console.error(err);
            setMessage(err instanceof Error ? err.message : "Lỗi kết nối máy chủ. Vui lòng thử lại sau!");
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
            {/* display Loading khi submitting */}
            {isSubmitting &&
                <Loading />
            }
            <h3 className={styles.cardTitle}>Xử lý đơn hàng</h3>
            <div className={styles.actionForm}>

                {/* auto hide when no error or after 5s */}
                {message && <div className={styles.errorText}>⚠ {message}</div>}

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
                                                onChange={(e) => { setDeliveryAddress(e.target.value); markDirty(); }}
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
                                                    onChange={(e) => { setDeliveryPersonId(e.target.value); markDirty(); }}
                                                    className={styles.select}
                                                    style={{ padding: "0.4rem 0.5rem" }}
                                                    disabled={isSubmitting}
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
                                                onChange={(e) => { setVehicleInfo(e.target.value); markDirty(); }}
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
                                                onChange={(e) => { setDispatchNote(e.target.value); markDirty(); }}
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
                                onClick={() => handleTransition(currentStatus)}
                                className={styles.actionBtn}
                                style={{ backgroundColor: "var(--color-primary)", width: "fit-content", margin: "0 auto" }}
                                disabled={isSubmitting}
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
                            {hasUpdatePaymentPermission && currentPaymentStatus !== PaymentStatus.PAID && createById === actorId ? (
                                <>
                                    <select
                                        value={paymentStatus}
                                        onChange={(e) => { setPaymentStatus(e.target.value as PaymentStatus); markDirty(); }}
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
                                        onClick={() => handleTransition(currentStatus)}
                                        className={styles.actionBtn}
                                        style={{ backgroundColor: "var(--color-primary)", width: "fit-content", margin: "0 auto" }}
                                        disabled={isSubmitting}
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
                                            onChange={(e) => { setApprovalNote(e.target.value); markDirty(); }}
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
                                                setNote(approvalNote);
                                                handleTransition(currentStatus, PaymentStatus.PAID, approvalNote);
                                            }}
                                            className={styles.actionBtn}
                                            style={{
                                                backgroundColor: "var(--color-success)",
                                                color: "#fff",
                                                width: "fit-content",
                                            }}
                                            disabled={isSubmitting}
                                        >
                                            ✅ Duyệt thanh toán
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const newNote = approvalNote || "Kế toán từ chối duyệt thanh toán";
                                                setPaymentStatus(PaymentStatus.NOT_CONFIRMED);
                                                setNote(newNote);
                                                handleTransition(currentStatus, PaymentStatus.NOT_CONFIRMED, newNote);
                                            }}
                                            className={styles.actionBtn}
                                            style={{
                                                backgroundColor: "var(--color-danger)",
                                                color: "#fff",
                                                width: "fit-content",
                                            }}
                                            disabled={isSubmitting}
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
                                onChange={(e) => { setNote(e.target.value); markDirty(); }}
                                placeholder="Ghi chú thêm..."
                                className={styles.textarea}
                                style={{ minHeight: "100px", fontSize: "0.85rem" }}
                                disabled={isSubmitting}
                            />
                        </div>

                        {/* Các nút bấm kích hoạt trạng thái tiếp theo */}
                        <div className={styles.field}>
                            <label className={styles.label}>Hành động chuyển trạng thái:</label>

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
                                        disabled={isSubmitting}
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
