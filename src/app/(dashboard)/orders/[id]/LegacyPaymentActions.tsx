"use client";

import { useEffect, useRef, useState } from "react";
import { PaymentStatus, PhotoType } from "@prisma/client";
import { updatePaymentCommand } from "@/modules/orders/actions";
import { PAYMENT_COLORS, PAYMENT_LABELS } from "@/modules/orders/transitions";
import { getAllowedPaymentTransitions } from "@/modules/orders/domain/paymentStateMachine";
import PhotoUploadSection, { ViewImageMulti, type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import styles from "@/shared/components/order/orderDetail.module.css";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import { useOrderActionPanel } from "./OrderActionPanelContext";

interface LegacyPaymentActionsProps {
  orderId: number;
  createById: number;
  actorId: number;
  currentPaymentStatus: PaymentStatus;
  canUpdate: boolean;
  canApprove: boolean;
  photos?: OrderPhotoView[];
  onDirtyChange?: (dirty: boolean) => void;
  onUploadingChange?: (uploading: boolean, inputId: string) => void;
  onSuccess?: (message: string, toPayment: PaymentStatus) => void;
}

export function LegacyPaymentActions({
  orderId,
  createById,
  actorId,
  currentPaymentStatus,
  canUpdate,
  canApprove,
  photos,
  onDirtyChange,
  onUploadingChange,
  onSuccess,
}: LegacyPaymentActionsProps) {
  const { version, acceptVersion, refresh } = useOrderActionPanel();
  const [paymentStatus, setPaymentStatus] = useState(currentPaymentStatus);
  const [acknowledged, setAcknowledged] = useState(currentPaymentStatus);
  const [approvalNote, setApprovalNote] = useState("");
  const [conflict, setConflict] = useState<PaymentStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  useLoadingScope(isSubmitting, "Đang lưu thanh toán…");
  const { feedback, setFeedback, clearFeedback } = useFeedback();
  const lastServerSnapshot = useRef(currentPaymentStatus);
  const isDirty = paymentStatus !== acknowledged || approvalNote.trim().length > 0;
  const { markDirty, markClean } = useDirtyGuard(refresh);

  useEffect(() => {
    if (isDirty) markDirty();
    else markClean();
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, markClean, markDirty, onDirtyChange]);

  useEffect(() => {
    if (lastServerSnapshot.current === currentPaymentStatus) return;
    const timer = window.setTimeout(() => {
      if (isDirty) {
        setConflict(currentPaymentStatus);
      } else {
        setPaymentStatus(currentPaymentStatus);
        setAcknowledged(currentPaymentStatus);
        setApprovalNote("");
      }
      lastServerSnapshot.current = currentPaymentStatus;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentPaymentStatus, isDirty]);



  function acceptRemoteChange() {
    if (!conflict) return;
    setPaymentStatus(conflict);
    setAcknowledged(conflict);
    setApprovalNote("");
    setConflict(null);
  }

  function continueEditing() {
    if (!conflict) return;
    setAcknowledged(conflict);
    setConflict(null);
  }

  const paymentPhotos = photos?.filter((photo) => photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) ?? [];

  // X6: Chỉ cho phép các cạnh chuyển hợp lệ từ paymentStateMachine, không cho chọn thẳng PAID từ chưa trả.
  const allowedManualTargets = getAllowedPaymentTransitions(currentPaymentStatus).filter(
    (target) => target !== PaymentStatus.PAID && !(currentPaymentStatus === PaymentStatus.AWAIT_APPROVAL),
  );
  const canSelectManual =
    canUpdate &&
    createById === actorId &&
    currentPaymentStatus !== PaymentStatus.PAID &&
    currentPaymentStatus !== PaymentStatus.AWAIT_APPROVAL &&
    allowedManualTargets.length > 0;
  const selectOptions = [currentPaymentStatus, ...allowedManualTargets];

  async function save(toPayment = paymentStatus, note = approvalNote) {
    if (toPayment === PaymentStatus.PAID && paymentPhotos.length === 0) {
      setFeedback({ type: "error", text: "Cần có ít nhất 1 ảnh xác nhận thanh toán trước khi duyệt." });
      return;
    }
    setFeedback(null);
    setIsSubmitting(true);
    setPaymentStatus(toPayment);
    try {
      const result = await updatePaymentCommand({
        orderId,
        version,
        expectedPaymentStatus: acknowledged,
        toPayment,
        note: note.trim() || undefined,
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error.message });
        refresh();
        return;
      }
      acceptVersion(result.data.version);
      setAcknowledged(toPayment);
      setApprovalNote("");
      setConflict(null);
      setFeedback({ type: "success", text: "Cập nhật thanh toán thành công." });
      onSuccess?.("Đã cập nhật trạng thái thanh toán.", toPayment);
      refresh();
    } catch (error) {
      console.error(error);
      setFeedback({
        type: "error",
        text: error instanceof Error ? error.message : "Không thể cập nhật thanh toán.",
      });
      refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className={styles.subActionCard}>
      {conflict && (
        <ConfirmDialog
          variant="warning"
          title="Có cập nhật mới"
          description="Có cập nhật mới cho thông tin thanh toán ghi đè thông tin đang chỉnh sửa. Bạn có muốn chấp nhận thay đổi hay tiếp tục chỉnh sửa?"
          confirmText="Chấp nhận thay đổi"
          cancelText="Tiếp tục chỉnh sửa"
          onConfirm={acceptRemoteChange}
          onCancel={continueEditing}
        />
      )}
      <ActionFeedback value={feedback} onDismiss={clearFeedback} />
      <label className={styles.label}>Cập nhật trạng thái thanh toán:</label>

      {canSelectManual ? (
        <>
          <select
            value={paymentStatus}
            onChange={(event) => setPaymentStatus(event.target.value as PaymentStatus)}
            className={styles.select}
            style={{ fontSize: "16px", minHeight: "44px" }}
            disabled={isSubmitting}
          >
            {selectOptions.map((key) => (
              <option key={key} value={key} style={{ color: PAYMENT_COLORS[key] }}>
                {PAYMENT_LABELS[key]}
              </option>
            ))}
          </select>

          {paymentStatus === PaymentStatus.AWAIT_APPROVAL && (
            <div className={styles.field} style={{ gap: "0.25rem" }}>
              <PhotoUploadSection
                orderId={orderId}
                photoType={PhotoType.CONFIRM_RECEIPT_PAYMENT}
                label="Ảnh thanh toán nhân viên"
                existingPhotos={paymentPhotos}
                onUploadingChange={onUploadingChange}
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => void save()}
            className={styles.actionBtn}
            style={{ backgroundColor: "var(--color-primary)", width: "100%", maxWidth: "260px", minHeight: "48px", margin: "0 auto" }}
            disabled={isSubmitting || paymentStatus === acknowledged || conflict !== null}
          >
            {isSubmitting ? "Đang lưu..." : "Lưu thanh toán"}
          </button>
        </>
      ) : currentPaymentStatus === PaymentStatus.PAID ? (
        <div style={{
          padding: "0.75rem",
          borderRadius: "8px",
          backgroundColor: "var(--color-success-bg, #E8F5E9)",
          border: "1px solid var(--color-success, #81C784)",
          fontSize: "0.85rem",
          color: "var(--color-success-text, #1B5E20)",
          fontWeight: 600,
          textAlign: "center",
        }}>
          ✅ Đơn hàng đã được xác nhận thanh toán thành công.
        </div>
      ) : !(canApprove && currentPaymentStatus === PaymentStatus.AWAIT_APPROVAL) ? (
        <div style={{
          padding: "0.75rem",
          borderRadius: "8px",
          backgroundColor: "var(--color-error-bg, #FFEBEE)",
          border: "1px solid var(--color-error, #E57373)",
          fontSize: "0.85rem",
          color: "var(--color-error-text, #C62828)",
          fontWeight: 600,
          textAlign: "center",
        }}>
          ⛔ Bạn chưa thể cập nhật trạng thái thanh toán.
        </div>
      ) : null}

      {canApprove && currentPaymentStatus === PaymentStatus.AWAIT_APPROVAL && (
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

          {createById !== actorId ? (
            <div className={styles.field} style={{ gap: "0.25rem" }}>
              <label style={{ fontSize: "0.85rem", fontWeight: 600 }}>Ảnh thanh toán nhân viên:</label>
              {paymentPhotos.length > 0 ? (
                <ViewImageMulti
                  filePaths={paymentPhotos.map((photo) => photo.filePath)}
                  thumbnailPaths={paymentPhotos.map((photo) => photo.thumbnailPath)}
                  photoIds={paymentPhotos.map((photo) => photo.id)}
                  deletePermission={false}
                />
              ) : (
                <div style={{ color: "var(--color-muted)", fontSize: "0.9rem", marginTop: "0.5rem" }}>
                  Chưa có hình ảnh thanh toán cho đơn hàng này.
                </div>
              )}
            </div>
          ) : canUpdate ? (
            <div className={styles.field} style={{ gap: "0.25rem" }}>
              <PhotoUploadSection
                orderId={orderId}
                photoType={PhotoType.CONFIRM_RECEIPT_PAYMENT}
                label="Ảnh thanh toán nhân viên (bắt buộc trước khi duyệt)"
                existingPhotos={paymentPhotos}
                onUploadingChange={onUploadingChange}
              />
            </div>
          ) : null}

          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600 }}>Ghi chú duyệt:</label>
            <textarea
              value={approvalNote}
              onChange={(event) => setApprovalNote(event.target.value)}
              placeholder="Nhập ghi chú duyệt hoặc lý do từ chối..."
              maxLength={1000}
              className={styles.textarea}
              style={{ minHeight: "64px", fontSize: "16px" }}
              disabled={isSubmitting}
            />
          </div>

          {paymentPhotos.length === 0 && (
            <p style={{ color: "var(--color-warning, #854807)", fontSize: "0.85rem", margin: 0 }}>
              Cần có ảnh xác nhận thanh toán trước khi duyệt sang Đã thanh toán.
            </p>
          )}

          <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => void save(PaymentStatus.PAID, approvalNote)}
              className={styles.actionBtn}
              style={{ backgroundColor: "var(--color-success)", color: "#fff", minHeight: "48px", width: "fit-content", minWidth: "160px" }}
              disabled={isSubmitting || conflict !== null || paymentPhotos.length === 0}
            >
              ✅ Duyệt thanh toán
            </button>
            <button
              type="button"
              onClick={() => void save(
                PaymentStatus.NOT_CONFIRMED,
                approvalNote || "Kế toán từ chối duyệt thanh toán",
              )}
              className={styles.actionBtn}
              style={{ backgroundColor: "var(--color-danger)", color: "#fff", width: "fit-content" }}
              disabled={isSubmitting || conflict !== null}
            >
              ❌ Từ chối
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
