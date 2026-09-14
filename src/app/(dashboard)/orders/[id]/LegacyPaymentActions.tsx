"use client";

import { useEffect, useRef, useState } from "react";
import { PaymentStatus, PhotoType } from "@prisma/client";
import { updatePaymentCommand } from "@/modules/orders/actions";
import { PAYMENT_COLORS, PAYMENT_LABELS } from "@/modules/orders/transitions";
import PhotoUploadSection, { ViewImageMulti, type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import styles from "@/shared/components/order/orderDetail.module.css";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import { useOrderActionPanel } from "./OrderActionPanelContext";

interface LegacyPaymentActionsProps {
  orderId: number;
  createById: number;
  actorId: number;
  currentPaymentStatus: PaymentStatus;
  canUpdate: boolean;
  canApprove: boolean;
  photos?: OrderPhotoView[];
}

export function LegacyPaymentActions({
  orderId,
  createById,
  actorId,
  currentPaymentStatus,
  canUpdate,
  canApprove,
  photos,
}: LegacyPaymentActionsProps) {
  const { version, acceptVersion, refresh } = useOrderActionPanel();
  const [paymentStatus, setPaymentStatus] = useState(currentPaymentStatus);
  const [acknowledged, setAcknowledged] = useState(currentPaymentStatus);
  const [approvalNote, setApprovalNote] = useState("");
  const [conflict, setConflict] = useState<PaymentStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { feedback, setFeedback, clearFeedback } = useFeedback();
  const lastServerSnapshot = useRef(currentPaymentStatus);
  const isDirty = paymentStatus !== acknowledged || approvalNote.trim().length > 0;
  const { markDirty, markClean } = useDirtyGuard(refresh);

  useEffect(() => {
    if (isDirty) markDirty();
    else markClean();
  }, [isDirty, markClean, markDirty]);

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

  async function save(toPayment = paymentStatus, note = approvalNote) {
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

  const paymentPhotos = photos?.filter((photo) => photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT) ?? [];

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

      {canUpdate && (isDirty || currentPaymentStatus !== PaymentStatus.PAID) && createById === actorId ? (
        <>
          <select
            value={paymentStatus}
            onChange={(event) => setPaymentStatus(event.target.value as PaymentStatus)}
            className={styles.select}
            disabled={isSubmitting}
          >
            {Object.entries(PAYMENT_LABELS).map(([key, value]) => {
              if (key === PaymentStatus.PAID) return null;
              return (
                <option key={key} value={key} style={{ color: PAYMENT_COLORS[key as PaymentStatus] }}>
                  {value}
                </option>
              );
            })}
            {canApprove && (
              <option value={PaymentStatus.PAID} style={{ color: PAYMENT_COLORS.PAID }}>
                {PAYMENT_LABELS.PAID}
              </option>
            )}
          </select>

          {(paymentStatus === PaymentStatus.PAID || paymentStatus === PaymentStatus.AWAIT_APPROVAL) && (
            <div className={styles.field} style={{ gap: "0.25rem" }}>
              <PhotoUploadSection
                orderId={orderId}
                photoType={PhotoType.CONFIRM_RECEIPT_PAYMENT}
                label="Ảnh thanh toán"
                existingPhotos={paymentPhotos}
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => void save()}
            className={styles.actionBtn}
            style={{ backgroundColor: "var(--color-primary)", width: "fit-content", margin: "0 auto" }}
            disabled={isSubmitting || paymentStatus === acknowledged || conflict !== null}
          >
            {isSubmitting ? "Đang lưu..." : "Lưu trạng thái thanh toán"}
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

          {createById !== actorId && (
            <div className={styles.field} style={{ gap: "0.25rem" }}>
              <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Ảnh thanh toán:</label>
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
          )}

          <div className={styles.field} style={{ gap: "0.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600 }}>Ghi chú duyệt:</label>
            <textarea
              value={approvalNote}
              onChange={(event) => setApprovalNote(event.target.value)}
              placeholder="Nhập ghi chú duyệt hoặc lý do từ chối..."
              className={styles.textarea}
              style={{ minHeight: "60px", fontSize: "0.85rem" }}
              disabled={isSubmitting}
            />
          </div>

          <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center" }}>
            <button
              type="button"
              onClick={() => void save(PaymentStatus.PAID, approvalNote)}
              className={styles.actionBtn}
              style={{ backgroundColor: "var(--color-success)", color: "#fff", width: "fit-content" }}
              disabled={isSubmitting || conflict !== null}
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
