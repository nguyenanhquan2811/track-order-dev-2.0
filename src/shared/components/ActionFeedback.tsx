"use client";

import { useEffect } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";
import styles from "./ActionFeedback.module.css";
import { Portal } from "@/shared/components/Portal";
import type { FeedbackValue } from "@/shared/hooks/useFeedback";

export type ActionFeedbackValue = FeedbackValue | null;

export interface ActionFeedbackProps {
  value: ActionFeedbackValue;
  onClose?: () => void;
  onDismiss?: () => void;
  timeoutMs?: number;
  className?: string;
}

/**
 * Component hiển thị thông báo trạng thái/lỗi dạng floating toast cố định ở đỉnh màn hình,
 * sử dụng Portal gắn vào document.body để không làm biến dạng layout của các component gọi nó.
 */
export function ActionFeedback({
  value,
  onClose,
  onDismiss,
  timeoutMs = 5000,
  className,
}: ActionFeedbackProps) {
  const handleClose = onClose ?? onDismiss;

  useEffect(() => {
    if (!value || !handleClose || timeoutMs <= 0) return;
    const timer = setTimeout(() => {
      handleClose();
    }, timeoutMs);
    return () => clearTimeout(timer);
  }, [value, handleClose, timeoutMs]);

  if (!value) return null;

  const isSuccess = value.type === "success";

  return (
    <Portal>
      <div
        className={`${styles.toast} ${isSuccess ? styles.success : styles.error} ${className ?? ""}`}
        role={isSuccess ? "status" : "alert"}
        aria-live="polite"
      >
        <div className={styles.body}>
          <span className={styles.icon} aria-hidden="true">
            {isSuccess ? <CheckCircle2 size={19} /> : <AlertCircle size={19} />}
          </span>
          <span className={styles.text}>{value.text}</span>
        </div>
        {handleClose && (
          <button
            type="button"
            onClick={handleClose}
            className={styles.closeBtn}
            aria-label="Đóng thông báo"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </Portal>
  );
}
