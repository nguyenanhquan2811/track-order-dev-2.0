"use client";

import { useEffect, useRef, useState } from "react";
import { OrderDelivery, OrderStatus } from "@prisma/client";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import { ConfirmDeliveredDialog } from "@/shared/components/order/ConfirmDeliveredDialog";
import { OrderRealtimeConflictDialog } from "@/shared/components/order/OrderRealtimeConflictDialog";
import styles from "@/shared/components/order/orderDetail.module.css";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { ActionFeedback, type ActionFeedbackValue } from "./ActionFeedback";
import { useOrderActionPanel } from "./OrderActionPanelContext";
import type { DeliverySnapshot } from "./DeliveryActions";
import {
  getMissingPreparedRequirements,
  PREPARED_REQUIREMENT_LABELS,
} from "@/modules/orders/domain/preparedRequirements";

interface OrderStatusActionsProps {
  orderId: number;
  orderCode: string;
  currentStatus: OrderStatus;
  orderDelivery: OrderDelivery;
  allowedTransitions: OrderStatus[];
  deliveryIsDirty: boolean;
  deliverySnapshot: DeliverySnapshot;
}

export function OrderStatusActions({
  orderId,
  orderCode,
  currentStatus,
  orderDelivery,
  allowedTransitions,
  deliveryIsDirty,
  deliverySnapshot,
}: OrderStatusActionsProps) {
  const { version, acceptVersion, refresh } = useOrderActionPanel();
  const [note, setNote] = useState("");
  const [acknowledged, setAcknowledged] = useState(currentStatus);
  const [conflict, setConflict] = useState<OrderStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmDelivered, setShowConfirmDelivered] = useState(false);
  const [feedback, setFeedback] = useState<ActionFeedbackValue>(null);
  const lastServerSnapshot = useRef(currentStatus);
  const isDirty = note.trim().length > 0;
  const { markDirty, markClean } = useDirtyGuard(refresh);
  const missingPreparedRequirements = getMissingPreparedRequirements(
    orderDelivery,
    deliverySnapshot,
  );

  useEffect(() => {
    if (isDirty) markDirty();
    else markClean();
  }, [isDirty, markClean, markDirty]);

  useEffect(() => {
    if (lastServerSnapshot.current === currentStatus) return;
    const timer = window.setTimeout(() => {
      if (isDirty) setConflict(currentStatus);
      else setAcknowledged(currentStatus);
      lastServerSnapshot.current = currentStatus;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentStatus, isDirty]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // hàm xử lý chuyển trạng thái đơn hàng
  async function transition(toStatus: OrderStatus) {
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const result = await transitionOrderStatusCommand({
        orderId,
        version,
        expectedOrderStatus: acknowledged,
        toStatus,
        note: note.trim() || undefined,
      });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error.message });
        refresh();
        return;
      }
      acceptVersion(result.data.version);
      setAcknowledged(toStatus);
      setNote("");
      setConflict(null);
      setFeedback({ type: "success", text: "Cập nhật trạng thái đơn hàng thành công." });
      refresh();
    } catch (error) {
      console.error(error);
      setFeedback({ type: "error", text: error instanceof Error ? error.message : "Không thể cập nhật trạng thái đơn hàng." });
      refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleStatusClick(status: OrderStatus) {
    if (
      (acknowledged === OrderStatus.DELIVERING || currentStatus === OrderStatus.DELIVERING) &&
      status === OrderStatus.DELIVERED
    ) {
      setShowConfirmDelivered(true);
      return;
    }
    void transition(status);
  }

  return (
    <div className={styles.subActionCard}>
      {showConfirmDelivered && (
        <ConfirmDeliveredDialog
          orderCode={orderCode}
          note={note}
          isSubmitting={isSubmitting}
          onCancel={() => setShowConfirmDelivered(false)}
          onConfirm={() => {
            setShowConfirmDelivered(false);
            void transition(OrderStatus.DELIVERED);
          }}
        />
      )}
      {conflict && (
        <OrderRealtimeConflictDialog
          scope="status"
          onAcceptRemote={() => {
            setAcknowledged(conflict);
            setNote("");
            setConflict(null);
          }}
          onContinueEditing={() => {
            setAcknowledged(conflict);
            setConflict(null);
          }}
        />
      )}
      <ActionFeedback value={feedback} />
      <div className={styles.field}>
        <label className={styles.label}>Ghi chú cập nhật đơn hàng:</label>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Ghi chú thêm..."
          className={styles.textarea}
          style={{ minHeight: "100px", fontSize: "0.85rem" }}
          disabled={isSubmitting}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.label}>Hành động chuyển trạng thái:</label>
        {deliveryIsDirty && (
          <p style={{ color: "var(--color-warning)", fontSize: "0.85rem", margin: 0 }}>
            Hãy lưu thông tin vận chuyển trước khi chuyển trạng thái.
          </p>
        )}
        {!deliveryIsDirty &&
          allowedTransitions.includes(OrderStatus.PREPARED) &&
          missingPreparedRequirements.length > 0 && (
          <p role="alert" style={{ color: "var(--color-warning)", fontSize: "0.85rem", margin: 0 }}>
            Chưa thể chuyển sang Đã soạn: thiếu {missingPreparedRequirements
              .map((requirement) => PREPARED_REQUIREMENT_LABELS[requirement])
              .join(", ")}.
          </p>
        )}
        <div className={styles.buttonGroup}>
          {allowedTransitions.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => handleStatusClick(status)}
              className={`${styles.actionBtn} ${isSubmitting ? styles.loading : ""}`}
              style={{
                backgroundColor: STATUS_COLORS[status],
                color: STATUS_TEXT_COLORS[status],
                border: `1px solid ${STATUS_TEXT_COLORS[status]}`,
              }}
              disabled={
                isSubmitting ||
                deliveryIsDirty ||
                conflict !== null ||
                (status === OrderStatus.PREPARED && missingPreparedRequirements.length > 0)
              }
            >
              {isSubmitting ? "Loading..." : STATUS_LABELS[status]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
