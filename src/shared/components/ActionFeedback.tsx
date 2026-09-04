"use client";

import { useEffect } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";
import styles from "@/shared/components/order/orderDetail.module.css";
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
        className={`${isSuccess ? styles.successText : styles.errorText} ${className ?? ""}`}
        role={isSuccess ? "status" : "alert"}
      >
        <span style={{ display: "inline-flex", flexShrink: 0 }} aria-hidden="true">
          {isSuccess ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
        </span>
        <span style={{ lineHeight: 1.4 }}>{value.text}</span>
        {handleClose && (
          <button
            type="button"
            onClick={handleClose}
            style={{
              background: "none",
              border: "none",
              color: "#ffffff",
              cursor: "pointer",
              marginLeft: "0.5rem",
              padding: "2px",
              display: "inline-flex",
              alignItems: "center",
              opacity: 0.8,
              borderRadius: "4px",
            }}
            onMouseOver={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseOut={(e) => (e.currentTarget.style.opacity = "0.8")}
            aria-label="Đóng thông báo"
          >
            <X size={15} />
          </button>
        )}
      </div>
    </Portal>
  );
}
