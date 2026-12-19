"use client";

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
  successHref?: string;
  expectedDeliveryPersonId: number | null;
}

function BaseDriverActionButton({
  orderId,
  driverIdOrNull,
  version,
  note,
  label,
  variant,
  successMessage,
  successHref,
  expectedDeliveryPersonId,
}: BaseDriverActionButtonProps) {
  const router = useRouter();
  const { feedback, setSuccess, setError, clearFeedback } = useFeedback(3500);
  const [isPending, startTransition] = useTransition();

  const handleAction = async () => {
    if (isPending) return;
    if (variant === "danger" && !window.confirm("Hủy nhận giao đơn này? Đơn hàng sẽ quay về hàng chờ giao.")) return;
    clearFeedback();
    try {
      const { assignDriverCommand } = await import("@/modules/orders/actions");
      const result = await assignDriverCommand({
        orderId,
        driverIdOrNull,
        version,
        expectedDeliveryPersonId,
        note,
      });

      if (result.success) {
        setSuccess(successMessage);
        if (successHref) router.push(successHref);
        else router.refresh();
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
          minHeight: "50px",
          borderRadius: "var(--radius-sm)",
          border: "none",
          cursor: isPending ? "not-allowed" : "pointer",
          fontSize: "0.9rem",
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
export default function ReceiptOrder({ orderId, userId, version }: ReceiptOrderProps & { userId: number }) {
  return (
    <BaseDriverActionButton
      orderId={orderId}
      driverIdOrNull={userId}
      version={version}
      note="Tài xế tự nhận giao hàng"
      label="Nhận giao hàng"
      variant="primary"
      successMessage="Đã nhận giao hàng."
      expectedDeliveryPersonId={null}
    />
  );
}

// Component hủy nhận đơn giao hàng
export function UnReciptOrder({ orderId, version, userId, returnToUrl }: ReceiptOrderProps & { userId: number; returnToUrl: string }) {
  return (
    <BaseDriverActionButton
      orderId={orderId}
      driverIdOrNull={null}
      version={version}
      note="Tài xế hủy giao hàng"
      label="Hủy giao hàng"
      variant="danger"
      successMessage="Đã hủy giao hàng."
      expectedDeliveryPersonId={userId}
      successHref={returnToUrl}
    />
  );
}
