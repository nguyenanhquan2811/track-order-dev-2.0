"use client";

export type EditableOrderScope = "basic" | "delivery" | "payment" | "status";

const SCOPE_LABELS: Record<EditableOrderScope, string> = {
  basic: "thông tin cơ bản",
  delivery: "thông tin giao hàng",
  payment: "thông tin thanh toán",
  status: "trạng thái đơn hàng",
};

export function OrderRealtimeConflictDialog({
  scope,
  onAcceptRemote,
  onContinueEditing,
}: {
  scope: EditableOrderScope;
  onAcceptRemote: () => void;
  onContinueEditing: () => void;
}) {
  return (
    <div
      role="presentation"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100_000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
        background: "rgba(15, 23, 42, 0.55)",
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="order-realtime-conflict-title"
        aria-describedby="order-realtime-conflict-description"
        style={{
          width: "min(32rem, 100%)",
          borderRadius: "12px",
          padding: "1.25rem",
          background: "var(--color-surface, #fff)",
          color: "var(--color-text, #111827)",
          boxShadow: "0 20px 50px rgba(15, 23, 42, 0.25)",
        }}
      >
        <h3 id="order-realtime-conflict-title" style={{ margin: "0 0 0.75rem", fontSize: "1.1rem" }}>
          Có cập nhật mới
        </h3>
        <p id="order-realtime-conflict-description" style={{ margin: 0, lineHeight: 1.55 }}>
          Có cập nhật mới cho {SCOPE_LABELS[scope]} ghi đè thông tin đang chỉnh sửa.
          Bạn có muốn chấp nhận thay đổi hay tiếp tục chỉnh sửa?
        </p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1.25rem", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={onContinueEditing}
            style={{
              border: "1px solid var(--color-primary)",
              borderRadius: "8px",
              padding: "0.6rem 0.9rem",
              background: "transparent",
              color: "var(--color-primary)",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Tiếp tục chỉnh sửa
          </button>
          <button
            type="button"
            onClick={onAcceptRemote}
            autoFocus
            style={{
              border: 0,
              borderRadius: "8px",
              padding: "0.6rem 0.9rem",
              background: "var(--color-primary)",
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Chấp nhận thay đổi
          </button>
        </div>
      </div>
    </div>
  );
}
