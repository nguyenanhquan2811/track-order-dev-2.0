"use client";

import { OrderStatus } from "@prisma/client";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import { DeleteOrder } from "@/shared/components/order/DeleteOrder";
import type { FoundContext } from "./orderActionShared";
import styles from "../orderDetailUx.module.css";

type CheckStockPanelProps = {
  tasks: OrderActionTask[];
  onSwitchTask: (taskId: OrderActionTaskId) => void;
};

export function CheckStockPanel({ tasks, onSwitchTask }: CheckStockPanelProps) {
  const prepare = tasks.some((candidate) => candidate.id === "prepare");
  const missing = tasks.some((candidate) => candidate.id === "missing");

  return (
    <div className={styles.stack}>
      <p className={styles.flag}>Chọn hướng xử lý sau khi kiểm tra hàng.</p>
      <div className={styles.inlineActionRow}>
        {prepare && (
          <button type="button" className={styles.secondaryBtn} onClick={() => onSwitchTask("prepare")}>
            Có hàng · Soạn hàng
          </button>
        )}
        {missing && (
          <button type="button" className={styles.secondaryBtn} onClick={() => onSwitchTask("missing")}>
            Thiếu hàng · Báo thiếu
          </button>
        )}
      </div>
    </div>
  );
}

export function DeleteOrderPanel({ order }: { order: FoundContext["order"] }) {
  return (
    <div className={styles.stack}>
      <div className={`${styles.flag} ${styles.flagDanger}`}>
        <strong>Vùng nguy hiểm · Xóa vĩnh viễn đơn {order.orderCode}</strong>
        <p>
          Không thể xóa nếu đơn đã phát sinh thanh toán, ảnh, rà soát hoặc yêu cầu NCC.
        </p>
      </div>
      <div>
        <DeleteOrder orderId={order.id} version={order.version} />
      </div>
    </div>
  );
}

type StatusNotePanelProps = {
  task: OrderActionTask;
  orderStatus: OrderStatus;
  note: string;
  isSubmitting: boolean;
  onNoteChange: (value: string) => void;
};

export function StatusNotePanel({
  task,
  orderStatus,
  note,
  isSubmitting,
  onNoteChange,
}: StatusNotePanelProps) {
  const isRisky = task.riskLevel === "risky";
  const guidance = (() => {
    if (task.id === "prepare") {
      if (orderStatus === OrderStatus.STOCK_READY) {
        return "Chuyển sang Đang soạn và đóng đợt cắt hiện tại.";
      }
      return orderStatus === OrderStatus.CREATED
        ? "Chuyển sang Đang soạn."
        : "Xác nhận đã soạn xong.";
    }
    if (task.id === "rollback") {
      return "Trả đơn về Đã soạn để điều phối lại.";
    }
    if (task.id === "cancel") {
      return "Đơn vẫn được giữ lại; yêu cầu thanh toán đang mở sẽ bị đóng.";
    }
    if (task.id === "reopen") {
      return "Về Đã tạo. Giữ nguyên tiền mặt/đã trả; trạng thái khác về Chưa thanh toán.";
    }
    if (task.id === "missing") {
      return task.missingSource === "production_mark_no_stock"
        ? "Báo Sales tạo đơn lập lệnh cắt."
        : "Chuyển sang Chưa có hàng (mở đợt cắt mới khi lập lệnh).";
    }
    return "";
  })();

  const hideNoteForF01 = task.id === "missing" && task.missingSource === "production_mark_no_stock";

  return (
    <div className={styles.stack}>
      <p className={`${styles.flag} ${isRisky ? styles.flagWarn : ""}`}>{guidance}</p>
      {!hideNoteForF01 && (
        <label className={styles.fieldLabel}>
          <span>Ghi chú cập nhật (không bắt buộc)</span>
          <textarea
            value={note}
            onChange={(e) => onNoteChange(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="Nhập ghi chú..."
            disabled={isSubmitting}
            className={styles.fieldTextarea}
          />
        </label>
      )}
    </div>
  );
}
