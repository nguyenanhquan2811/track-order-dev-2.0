"use client";

import { CheckCircle2, AlertCircle, X } from "lucide-react";
import type { FeedbackValue } from "@/shared/hooks/useFeedback";
import styles from "./FeedbackAlert.module.css";

export interface FeedbackAlertProps {
  value: FeedbackValue | null;
  onDismiss?: () => void;
  onClose?: () => void;
  className?: string;
}

/**
 * Component hiển thị thông báo phản hồi (thành công hoặc lỗi) chuẩn hóa.
 */
export function FeedbackAlert({ value, onDismiss, onClose, className }: FeedbackAlertProps) {
  if (!value) return null;

  const handleDismiss = onDismiss ?? onClose;
  const isSuccess = value.type === "success";

  return (
    <div
      className={`${styles.alert} ${isSuccess ? styles.success : styles.error} ${className ?? ""}`}
      role={isSuccess ? "status" : "alert"}
    >
      <span className={styles.icon} aria-hidden="true">
        {isSuccess ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
      </span>
      <span className={styles.content}>{value.text}</span>
      {handleDismiss && (
        <button
          type="button"
          onClick={handleDismiss}
          className={styles.closeButton}
          aria-label="Đóng thông báo"
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
