"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { updateOrderStatusAction } from "@/modules/orders/actions";
import { OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { STATUS_LABELS, STATUS_COLORS, PAYMENT_LABELS, PAYMENT_COLORS } from "@/modules/orders/transitions";
import styles from "./detail.module.css";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import { requirePermission } from "@/permissions/server";
import PhotoUploadSection from "@/app/(dashboard)/orders/[id]/UploadImage";
import Loading from "@/shared/components/Loading";
// 
interface Shipper {
    id: number;
    name: string;
    phone_number: string;
}

// 
interface ActionPanelProps {
    orderId: number;
    currentStatus: OrderStatus;
    currentPaymentStatus: PaymentStatus;
    allowedTransitions: OrderStatus[];
    shippers: Shipper[];
    // Thông tin vận chuyển hiện tại để điền mặc định vào form của điều phối
    initialAddress?: string | null;
    initialVehicle?: string | null;
    initialShipperId?: number | null;
    initialDispatchNote?: string | null;
    photos?: Array<{ photoType: PhotoType }>;
    session: any;
}

// 
export default function OrderActionPanel({
    orderId,
    currentStatus,
    currentPaymentStatus,
    allowedTransitions,
    shippers,

    initialAddress,
    initialVehicle,
    initialShipperId,
    initialDispatchNote,
    photos,
    session,
}: ActionPanelProps) {

    const permissions = session.user.permissions;

    const router = useRouter();
    const [note, setNote] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Trạng thái cho form điều phối
    const hasCoordinatorPermission = (hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_INFOR) && hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS));
    const [deliveryAddress, setDeliveryAddress] = useState(initialAddress || "");
    const [vehicleInfo, setVehicleInfo] = useState(initialVehicle || "");
    const [deliveryPersonId, setDeliveryPersonId] = useState<string>(initialShipperId ? String(initialShipperId) : "");
    const [dispatchNote, setDispatchNote] = useState(initialDispatchNote || "");

    // Trạng thái cho cập nhật payment (chỉ Sales hoặc Admin có quyền cập nhật payment)
    const hasUpdatePaymentPermission = hasPermission(permissions, PERMISSIONS.PAYMENT.UPDATE);
    const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(currentPaymentStatus);

    // gửi update trạng thái đơn hàng về server
    async function handleTransition(toStatus: OrderStatus) {
        // Reset error state
        setError(null);

        // check nghiệp vụ chụp ảnh của Delivery trước khi chuyển trạng thái đơn hàng
        const isDelivery = hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_STATUS);
        if (isDelivery) {
            const photoTypes = (photos || []).map(p => p.photoType);
            if (toStatus === "DELIVERING") {
                if (!photoTypes.includes("BEFORE_DELIVERY")) {
                    setError("Bạn phải chụp ảnh nhận hàng trước khi giao hàng.");
                    return;
                }
            }
            if (toStatus === "DELIVERED") {
                const hasAfter = photoTypes.includes("AFTER_DELIVERY");
                const hasReceipt = photoTypes.includes("RECEIPT");
                if (!hasAfter || !hasReceipt) {
                    setError("Bạn phải chụp ảnh bàn giao và ảnh ký xác nhận trước khi hoàn thành giao hàng.");
                    return;
                }
            }
        }

        // set trạng thái loading để tránh double submit
        setIsSubmitting(true);

        // gán các thông tin cần gửi
        const payload: any = {
            orderId,
            toStatus,
            note: note.trim() || undefined,
        };

        // Gửi kèm theo trạng thái thanh toán mới nếu có
        if (hasUpdatePaymentPermission) {
            payload.toPayment = paymentStatus;
        }

        // Gửi thông tin vận chuyển kèm theo nếu có
        if (hasCoordinatorPermission) {
            // nếu đơn hàng đang được giao thì không được cập nhật shipper, có lỗi thì submit nhưng k cập nhật shipper
            // if (currentStatus === "DELIVERING" && String(deliveryPersonId) != String(initialShipperId)) {
            //     setError("Không thể thay đổi shipper khi đơn hàng đang được giao!");
            // } else {
            //     payload.deliveryPersonId = deliveryPersonId ? Number(deliveryPersonId) : null;
            // }

            payload.deliveryPersonId = deliveryPersonId ? Number(deliveryPersonId) : null;

            payload.deliveryAddress = deliveryAddress.trim() || null;
            payload.vehicleInfo = vehicleInfo.trim() || null;
            payload.dispatchNote = dispatchNote.trim() || null;
        }

        try {
            // check permission: cập nhật trạng thái đơn hàng
            requirePermission(session, PERMISSIONS.ORDER.UPDATE_STATUS);

            // Gửi yêu cầu cập nhật trạng thái đơn hàng, cập nhật vận chuyển, thanh toán
            const result = await updateOrderStatusAction(payload);
            // Nếu có lỗi thì hiển thị lỗi
            if (!result.success) {
                setError(result.error || "Có lỗi xảy ra khi cập nhật trạng thái đơn.");
                return;
            }

            // Thành công: Xóa ghi chú cũ, tải lại trang
            setNote("");
            router.refresh();
        } catch (err) {
            // hiển thị lỗi
            console.error(err);
            setError("Lỗi kết nối máy chủ. Vui lòng thử lại sau! " + err);
        } finally {
            setIsSubmitting(false);
        }
    }

    // Nếu đơn hàng đã ở trạng thái Đã giao (DELIVERED) hoặc Hủy (CANCELLED) và tài khoản không có các phân quyền đặc biệt thì không hiển thị gì cả
    if (allowedTransitions.length === 0 && !hasUpdatePaymentPermission && !hasCoordinatorPermission) {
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
                {error && setTimeout(() => setError(null), 5000) && <div className={styles.errorText}>⚠ {error}</div>}

                {/* Form điền thông tin vận chuyển với quyền UPDATE_INFOR + UPDATE_STATUS*/}
                {hasCoordinatorPermission && currentStatus !== "DELIVERED" && (
                    <div className={styles.subActionCard}>
                        {hasCoordinatorPermission && (<div>
                            <span style={{ fontSize: "0.85rem", fontWeight: "700", color: "var(--color-primary)" }}>
                                THÔNG TIN ĐIỀU PHỐI VẬN CHUYỂN
                            </span>

                            {/* địa chỉ giao hàng */}
                            <div className={styles.field} style={{ gap: "0.25rem" }}>
                                <label style={{ fontSize: "0.8rem", fontWeight: "600" }}>Địa chỉ giao hàng *</label>
                                <input
                                    type="text"
                                    value={deliveryAddress}
                                    onChange={(e) => setDeliveryAddress(e.target.value)}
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
                                        onChange={(e) => setDeliveryPersonId(e.target.value)}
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
                                    onChange={(e) => setVehicleInfo(e.target.value)}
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
                                    onChange={(e) => setDispatchNote(e.target.value)}
                                    placeholder="Ghi chú thêm cho shipper..."
                                    className={styles.input}
                                    style={{ padding: "0.4rem 0.5rem" }}
                                    disabled={isSubmitting}
                                />
                            </div>
                        </div>)}
                        {/* Nếu Điều phối muốn lưu thông tin vận chuyển mà KHÔNG đổi trạng thái ngay, kèm loading button */}
                        <button
                            type="button"
                            onClick={() => handleTransition(currentStatus)}
                            className={styles.actionBtn}
                            style={{ backgroundColor: "var(--color-primary)" }}
                            disabled={isSubmitting}
                        >
                            Lưu thông tin vận chuyển
                        </button>
                    </div>
                )}

                {/* Cập nhật thanh toán dành riêng cho Sales / Admin */}
                {hasUpdatePaymentPermission && currentPaymentStatus !== "PAID" && (
                    <div className={styles.subActionCard}>
                        <label className={styles.label}>Cập nhật trạng thái thanh toán:</label>
                        <select
                            value={paymentStatus}
                            onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                            className={styles.select}
                            disabled={isSubmitting}
                        >
                            <option value="NOT_CONFIRMED" style={{ color: PAYMENT_COLORS.NOT_CONFIRMED }}>{PAYMENT_LABELS.NOT_CONFIRMED}</option>
                            <option value="PAY_LATER" style={{ color: PAYMENT_COLORS.PAY_LATER }}>{PAYMENT_LABELS.PAY_LATER}</option>
                            <option value="DEBT" style={{ color: PAYMENT_COLORS.DEBT }}>{PAYMENT_LABELS.DEBT}</option>
                            <option value="CASH" style={{ color: PAYMENT_COLORS.CASH }}>{PAYMENT_LABELS.CASH}</option>
                            <option value="PAID" style={{ color: PAYMENT_COLORS.PAID }}>{PAYMENT_LABELS.PAID}</option>
                        </select>

                        {/* add image payment for paid */}
                        {paymentStatus === "PAID" && (
                            <div className={styles.field} style={{ gap: "0.25rem" }}>
                                <PhotoUploadSection
                                    orderId={orderId}
                                    photoType={PhotoType.CONFIRM_RECEIPT_PAYMENT}
                                    label="Ảnh thanh toán"
                                    existingPhotos={photos?.filter(p => p.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT)}
                                />
                            </div>
                        )}

                        {/* Nếu Sales hoặc Admin muốn lưu trạng thái thanh toán mà KHÔNG thay đổi trạng thái đơn */}
                        <button
                            type="button"
                            onClick={() => handleTransition(currentStatus)}
                            className={styles.actionBtn}
                            style={{ backgroundColor: "var(--color-primary)", marginTop: "0.6rem" }}
                            disabled={isSubmitting}
                        >
                            Lưu trạng thái thanh toán
                        </button>
                    </div>
                )}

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

                            <div className={styles.buttonGroup}>
                                {/* Hiển thị các nút bấm chuyển trạng thái tiếp theo, loading button */}
                                {allowedTransitions.map((status) => (
                                    <button
                                        key={status}
                                        type="button"
                                        onClick={() => handleTransition(status)}
                                        className={`${styles.actionBtn} ${isSubmitting ? styles.loading : ""}`}
                                        style={{ backgroundColor: STATUS_COLORS[status] }}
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
