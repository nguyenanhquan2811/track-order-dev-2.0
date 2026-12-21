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
      <p className={styles.flag}>
        Chọn hướng xử lý sau khi kiểm tra hàng. Chọn hướng không thực hiện lệnh ghi.
      </p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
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
          Xóa khác với hủy đơn. Hệ thống sẽ chặn xóa nếu đơn đã có phân bổ tài chính, bằng chứng, hồ sơ rà soát hoặc yêu cầu nhà cung cấp đang hoạt động.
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
        return "Đơn sẽ chuyển sang Đang soạn và đóng hồ sơ đợt cắt hiện tại.";
      }
      return orderStatus === OrderStatus.CREATED
        ? "Đơn sẽ chuyển sang Đang soạn."
        : "Xác nhận hoàn tất soạn hàng trước khi điều phối giao.";
    }
    if (task.id === "rollback") {
      return "Huỷ chuyến giao hiện tại và trả đơn về Đã soạn để điều phối lại.";
    }
    if (task.id === "cancel") {
      return "Hủy khác với xóa. Đơn vẫn còn trong hệ thống; yêu cầu thanh toán đang hoạt động sẽ được đóng.";
    }
    if (task.id === "reopen") {
      return "Đơn về Đã tạo. Thanh toán tiền mặt hoặc đã trả được giữ nguyên; các trạng thái khác về Chưa thanh toán và có thể tạo lại yêu cầu chuyển khoản nếu có tổng tiền.";
    }
    if (task.id === "missing") {
      return task.missingSource === "production_mark_no_stock"
        ? "Mở đợt xử lý thiếu hàng. Sales tạo đơn sẽ nhận thông báo lập lệnh cắt."
        : "Đổi sang Chưa có hàng. Khi Sales lập lệnh cắt tiếp theo sẽ tính sang đợt mới.";
    }
    return "";
  })();

  const hideNoteForF01 = task.id === "missing" && task.missingSource === "production_mark_no_stock";

  return (
    <div className={styles.stack}>
      <p className={`${styles.flag} ${isRisky ? styles.flagWarn : ""}`}>{guidance}</p>
      {!hideNoteForF01 && (
        <label style={{ display: "grid", gap: 6, fontWeight: 600, fontSize: 14 }}>
          <span>Ghi chú cập nhật (không bắt buộc)</span>
          <textarea
            value={note}
            onChange={(e) => onNoteChange(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="Nhập ghi chú..."
            disabled={isSubmitting}
            style={{
              width: "100%",
              padding: 11,
              borderRadius: 10,
              border: "1px solid #c8d5e1",
              fontSize: 16,
            }}
          />
        </label>
      )}
    </div>
  );
}
