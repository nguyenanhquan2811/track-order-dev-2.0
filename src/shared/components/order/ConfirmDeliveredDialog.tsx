"use client";

import { useEffect } from "react";
import { CheckCircle2 } from "lucide-react";
import { Portal } from "@/shared/components/Portal";
import styles from "./ConfirmDeliveredDialog.module.css";

interface ConfirmDeliveredDialogProps {
  orderCode?: string;
  note?: string;
  isSubmitting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDeliveredDialog({
  orderCode,
  note,
  isSubmitting = false,
  onConfirm,
  onCancel,
}: ConfirmDeliveredDialogProps) {
  // Đóng modal khi bấm Escape
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSubmitting, onCancel]);

  // Khóa cuộn trang nền khi modal hiển thị
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  return (
    <Portal>
      <div
        className={styles.overlay}
        role="presentation"
        onClick={() => {
          if (!isSubmitting) onCancel();
        }}
      >
        <div
          className={styles.dialog}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-delivered-dialog-title"
          aria-describedby="confirm-delivered-dialog-desc"
          onClick={(e) => e.stopPropagation()}
        >
          <div className={styles.iconWrapper} aria-hidden="true">
            <CheckCircle2 size={30} strokeWidth={2.3} />
          </div>

          {orderCode !== undefined && (
            <div className={styles.badge}>
              <span>Đơn hàng {orderCode}</span>
            </div>
          )}

          <h3 id="confirm-delivered-dialog-title" className={styles.title}>
            Xác nhận hoàn thành đơn hàng
          </h3>

          <p id="confirm-delivered-dialog-desc" className={styles.description}>
            Bạn có chắc chắn muốn chuyển trạng thái đơn hàng sang <strong>Đã giao hàng</strong> không?
          </p>

          {note && note.trim().length > 0 && (
            <div className={styles.notePreview}>
              <span className={styles.noteLabel}>Ghi chú kèm theo:</span>
              <span>{note.trim()}</span>
            </div>
          )}

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btnCancel}
              onClick={onCancel}
              disabled={isSubmitting}
            >
              Huỷ
            </button>
            <button
              type="button"
              className={styles.btnConfirm}
              onClick={onConfirm}
              disabled={isSubmitting}
              autoFocus
            >
              {isSubmitting ? "Đang xử lý..." : "OK"}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
