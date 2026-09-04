"use client";

import { assignDriverCommand } from "@/modules/orders/actions";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";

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
  const { feedback, setSuccess, setError, clearFeedback } = useFeedback(3500);
  const [isPending, startTransition] = useTransition();

  const handleAction = async () => {
    if (isPending) return;
    clearFeedback();
    try {
      const result = await assignDriverCommand({
        orderId,
        driverIdOrNull,
        version,
        note,
      });

      if (result.success) {
        setSuccess(successMessage);
        if (onSuccessNavigate) {
          router.push(`/orders/${orderId}`);
        }
      } else {
        setError(result.error.message);
      }
    } catch {
      setError("Không thể xử lý. Vui lòng thử lại.");
    }
  };

  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column" }}>
      <ActionFeedback value={feedback} onClose={clearFeedback} />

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
