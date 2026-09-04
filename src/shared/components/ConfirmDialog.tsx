"use client";

import { useEffect, type ReactNode } from "react";
import { AlertTriangle, AlertCircle, CheckCircle2, HelpCircle } from "lucide-react";
import { Portal } from "@/shared/components/Portal";
import styles from "./ConfirmDialog.module.css";

export type ConfirmDialogVariant = "danger" | "warning" | "success" | "primary";

export interface ConfirmDialogProps {
  isOpen?: boolean;
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  note?: ReactNode;
  noteLabel?: ReactNode;
  variant?: ConfirmDialogVariant;
  icon?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  isSubmitting?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  children?: ReactNode;
}

const DEFAULT_ICONS: Record<ConfirmDialogVariant, ReactNode> = {
  danger: <AlertTriangle size={28} strokeWidth={2.3} />,
  warning: <AlertCircle size={28} strokeWidth={2.3} />,
  success: <CheckCircle2 size={28} strokeWidth={2.3} />,
  primary: <HelpCircle size={28} strokeWidth={2.3} />,
};

const VARIANT_CLASS: Record<ConfirmDialogVariant, string> = {
  danger: styles.variantDanger,
  warning: styles.variantWarning,
  success: styles.variantSuccess,
  primary: styles.variantPrimary,
};

/**
 * Component Dialog xác nhận dùng chung cho toàn bộ ứng dụng.
 * Hỗ trợ các biến thể màu sắc (danger, warning, success, primary),
 * phím tắt Escape, click ra ngoài để đóng, khóa cuộn trang, và Portal ra body.
 */
export function ConfirmDialog({
  isOpen = true,
  title,
  description,
  badge,
  note,
  noteLabel,
  variant = "primary",
  icon,
  confirmText = "Xác nhận",
  cancelText = "Hủy",
  isSubmitting = false,
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  // Đóng dialog khi nhấn phím Escape
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onCancel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onCancel]);

  // Khóa cuộn trang khi dialog đang mở
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const renderedIcon = icon ?? DEFAULT_ICONS[variant];
  const variantClass = VARIANT_CLASS[variant];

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
          className={`${styles.dialog} ${variantClass}`}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          aria-describedby="confirm-dialog-description"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Icon nhận diện trạng thái */}
          <div className={styles.iconWrapper} aria-hidden="true">
            {renderedIcon}
          </div>

          {/* Tag / Badge phụ trợ (nếu có) */}
          {badge && (
            <div className={styles.badge}>
              {badge}
            </div>
          )}

          {/* Tiêu đề */}
          <h3 id="confirm-dialog-title" className={styles.title}>
            {title}
          </h3>

          {/* Mô tả nội dung */}
          {description && (
            <div id="confirm-dialog-description" className={styles.description}>
              {description}
            </div>
          )}

          {/* Khung ghi chú hoặc nội dung tuỳ biến truyền qua children */}
          {(note || children) && (
            <div className={styles.customContent}>
              {note && (
                <div className={styles.notePreview}>
                  <span className={styles.noteLabel}>{noteLabel ?? "Ghi chú kèm theo:"}</span>
                  <span>{note}</span>
                </div>
              )}
              {children}
            </div>
          )}

          {/* Các nút hành động */}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btnCancel}
              onClick={onCancel}
              disabled={isSubmitting}
            >
              {cancelText}
            </button>
            <button
              type="button"
              className={styles.btnConfirm}
              onClick={onConfirm}
              disabled={isSubmitting}
              autoFocus
            >
              {confirmText}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
