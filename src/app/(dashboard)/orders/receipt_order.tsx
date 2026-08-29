"use client";

import { assignDriverCommand } from "@/modules/orders/actions";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export interface ReceiptOrderProps {
  orderId: number;
  userId?: number;
  version: number;
}

interface BaseDriverActionButtonProps {
  orderId: number;
  driverIdOrNull: number | null;
  version: number;
  note: string;
  label: string;
  variant: "primary" | "danger";
  successMessage: string;
  onSuccessNavigate?: boolean;
}

function BaseDriverActionButton({
  orderId,
  driverIdOrNull,
  version,
  note,
  label,
  variant,
  successMessage,
  onSuccessNavigate = false,
}: BaseDriverActionButtonProps) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleAction = async () => {
    if (isPending) return;
    try {
      const result = await assignDriverCommand({
        orderId,
        driverIdOrNull,
        version,
        note,
      });

      if (result.success) {
        setFeedback({ type: "success", text: successMessage });
        if (onSuccessNavigate) {
          router.push(`/orders/${orderId}`);
        } else {
          setTimeout(() => setFeedback(null), 3000);
        }
      } else {
        setFeedback({ type: "error", text: result.error.message });
        setTimeout(() => setFeedback(null), 4000);
      }
    } catch {
      setFeedback({ type: "error", text: "Không thể xử lý. Vui lòng thử lại." });
      setTimeout(() => setFeedback(null), 4000);
    }
  };

  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column" }}>
      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          style={{
            backgroundColor:
              feedback.type === "success" ? "var(--color-success)" : "var(--color-danger)",
            color: "var(--color-surface)",
            borderRadius: "var(--radius-md)",
            padding: "10px 16px",
            position: "fixed",
            top: "10%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            zIndex: 99999,
            boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
            fontSize: "0.85rem",
            fontWeight: 600,
          }}
        >
          {feedback.text}
        </p>
      )}

      <button
        type="button"
        onClick={() => startTransition(handleAction)}
        disabled={isPending}
        style={{
          color: "#ffffff",
          backgroundColor:
            variant === "primary" ? "var(--color-primary)" : "var(--color-danger)",
          padding: "12px 4px",
          minHeight: "20px",
          borderRadius: "var(--radius-sm)",
          border: "none",
          cursor: isPending ? "not-allowed" : "pointer",
          fontSize: "0.7rem",
          fontWeight: 700,
          letterSpacing: "-0.2px",
          width: "100%",
          boxSizing: "border-box",
          whiteSpace: "nowrap",
          textAlign: "center",
          opacity: isPending ? 0.65 : 1,
          transition: "all 0.15s ease",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          userSelect: "none",
        }}
      >
        {isPending ? "Đang xử lý…" : label}
      </button>
    </div>
  );
}

// ─── Exported Components ──────────────────────────────────────────────────────

// Component nhận đơn giao hàng (tài xế tự nhận đơn)
export default function ReceiptOrder({ orderId, userId, version }: ReceiptOrderProps) {
  return (
    <BaseDriverActionButton
      orderId={orderId}
      driverIdOrNull={userId ?? null}
      version={version}
      note="Tài xế tự nhận giao hàng"
      label="Nhận giao"
      variant="primary"
      successMessage="Đã nhận giao hàng."
      onSuccessNavigate={true}
    />
  );
}

// Component hủy nhận đơn giao hàng
export function UnReciptOrder({ orderId, version }: ReceiptOrderProps) {
  return (
    <BaseDriverActionButton
      orderId={orderId}
      driverIdOrNull={null}
      version={version}
      note="Tài xế hủy giao hàng"
      label="Hủy giao"
      variant="danger"
      successMessage="Đã hủy giao hàng."
      onSuccessNavigate={false}
    />
  );
}
