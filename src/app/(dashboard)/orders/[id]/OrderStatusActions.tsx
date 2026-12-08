"use client";

import { useEffect, useRef, useState } from "react";
import { OrderDelivery, OrderStatus } from "@prisma/client";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import styles from "@/shared/components/order/orderDetail.module.css";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { useOrderActionPanel } from "./OrderActionPanelContext";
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
  statusLabels?: Partial<Record<OrderStatus, string>>;
}

export function OrderStatusActions({
  orderId,
  orderCode,
  currentStatus,
  orderDelivery,
  allowedTransitions,
  statusLabels,
}: OrderStatusActionsProps) {
  const {
    version,
    acceptVersion,
    refresh,
    deliveryIsDirty,
    deliverySnapshot,
  } = useOrderActionPanel();
  const [note, setNote] = useState("");
  const [acknowledged, setAcknowledged] = useState(currentStatus);
  const [conflict, setConflict] = useState<OrderStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmDelivered, setShowConfirmDelivered] = useState(false);
  const { feedback, setFeedback, clearFeedback } = useFeedback();
  const lastServerSnapshot = useRef(currentStatus);
  const isDirty = note.trim().length > 0;
  const { markDirty, markClean } = useDirtyGuard(refresh);
  const missingPreparedRequirements = getMissingPreparedRequirements(
    orderDelivery,
    deliverySnapshot,
  );

  // đánh dấu trạng thái đã thay đổi hay chưa
  useEffect(() => {
    if (isDirty) markDirty();
    else markClean();
  }, [isDirty, markClean, markDirty]);

  // check conflict
  useEffect(() => {
    if (lastServerSnapshot.current === currentStatus) return;
    const timer = window.setTimeout(() => {
      if (isDirty) setConflict(currentStatus);
      else setAcknowledged(currentStatus);
      lastServerSnapshot.current = currentStatus;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentStatus, isDirty]);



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

      {/* hiển thị dialog xác nhận đã giao hàng */}
      {showConfirmDelivered && (
        <ConfirmDialog
          variant="success"
          badge={`Đơn hàng ${orderCode}`}
          title="Xác nhận hoàn thành đơn hàng"
          description={
            <span>
              Bạn có chắc chắn muốn chuyển trạng thái đơn hàng sang <strong>Đã giao hàng</strong> không?
            </span>
          }
          note={note.trim() ? note.trim() : undefined}
          confirmText={isSubmitting ? "Đang xử lý..." : "OK"}
          cancelText="Huỷ"
          isSubmitting={isSubmitting}
          onCancel={() => setShowConfirmDelivered(false)}
          onConfirm={() => {
            setShowConfirmDelivered(false);
            void transition(OrderStatus.DELIVERED);
          }}
        />
      )}

      {/* hiển thị dialog thông báo khi có xung đột */}
      {conflict && (
        <ConfirmDialog
          variant="warning"
          title="Có cập nhật mới"
          description="Có cập nhật mới cho trạng thái đơn hàng ghi đè thông tin đang chỉnh sửa. Bạn có muốn chấp nhận thay đổi hay tiếp tục chỉnh sửa?"
          confirmText="Chấp nhận thay đổi"
          cancelText="Tiếp tục chỉnh sửa"
          onConfirm={() => {
            setAcknowledged(conflict);
            setNote("");
            setConflict(null);
          }}
          onCancel={() => {
            setAcknowledged(conflict);
            setConflict(null);
          }}
        />
      )}

      {/* thông báo lỗi hoặc thành công khi chuyển trạng thái */}
      <ActionFeedback value={feedback} onDismiss={clearFeedback} />

      {/* ô nhập ghi chú khi cập nhật trạng thái đơn hàng */}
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

      {/* các nút chuyển trạng thái */}
      <div className={styles.field}>
        <label className={styles.label}>Hành động chuyển trạng thái:</label>

        {/* thông báo nếu chưa lưu thông tin vận chuyển */}
        {deliveryIsDirty && (
          <p style={{ color: "var(--color-warning)", fontSize: "0.85rem", margin: 0 }}>
            Hãy lưu thông tin vận chuyển trước khi chuyển trạng thái.
          </p>
        )}

        {/* thông báo nếu thiếu thông tin giao hàng */}
        {!deliveryIsDirty &&
          allowedTransitions.includes(OrderStatus.DELIVERING) &&
          missingPreparedRequirements.length > 0 && (
            <p role="alert" style={{ color: "var(--color-warning)", fontSize: "0.85rem", margin: 0 }}>
              Chưa thể giao hàng nếu thiếu {missingPreparedRequirements
                .map((requirement) => PREPARED_REQUIREMENT_LABELS[requirement])
                .join(", ")}.
            </p>
          )
        }

        {/* danh sách các nút chuyển trạng thái */}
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
                (status === OrderStatus.DELIVERING && missingPreparedRequirements.length > 0)
              }
            >
              {isSubmitting ? "Loading..." : (statusLabels?.[status] ?? STATUS_LABELS[status])}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
