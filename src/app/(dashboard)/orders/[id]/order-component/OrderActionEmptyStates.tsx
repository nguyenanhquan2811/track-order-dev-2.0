"use client";

import { AlertTriangle } from "lucide-react";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import { taskIcon } from "./orderActionShared";
import styles from "../orderDetailUx.module.css";

export function MutationReadbackAlert() {
  return (
    <section role="alert">
      <h2>Chưa xác nhận được kết quả lưu</h2>
      <p>Tải lại đơn để kiểm tra dữ liệu đã lưu trước khi thao tác tiếp.</p>
      <button type="button" className={styles.secondaryBtn} onClick={() => window.location.reload()}>
        Tải lại đơn
      </button>
    </section>
  );
}

export function NoTasksCard({ onBack }: { onBack: () => void }) {
  return (
    <section className={styles.card}>
      <div className={`${styles.cardInner} ${styles.stack}`}>
        <p className={styles.flag}>
          Tài khoản của bạn hiện không có thao tác khả dụng cho đơn hàng ở trạng thái này.
        </p>
        <div>
          <button type="button" className={styles.primaryBtn} onClick={onBack}>
            Về chi tiết đơn
          </button>
        </div>
      </div>
    </section>
  );
}

export function UnavailableTaskCard({ onBack }: { onBack: () => void }) {
  return (
    <section className={styles.card}>
      <div className={`${styles.cardInner} ${styles.stack}`}>
        <div className={`${styles.flag} ${styles.flagWarn}`} role="alert">
          <strong>Thao tác không còn khả dụng.</strong>
          <p>Vui lòng quay về chi tiết đơn.</p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className={styles.plainBtn} onClick={onBack}>
            Về chi tiết đơn
          </button>
        </div>
      </div>
    </section>
  );
}

export function ChooseRiskyTaskCard({
  tasks,
  onSelectTask,
}: {
  tasks: OrderActionTask[];
  onSelectTask: (taskId: OrderActionTaskId) => void;
}) {
  return (
    <section className={styles.card}>
      <div className={styles.cardTitle}>
        <AlertTriangle size={20} />
        <h2>Chọn thao tác</h2>
      </div>
      <div className={`${styles.cardInner} ${styles.stack}`}>
        <p className={styles.flag}>
          Chỉ còn các thao tác có tác động lớn. Chọn một thao tác bên dưới nếu bạn muốn tiếp tục.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {tasks.map((t) => (
            <button
              key={t.id}
              type="button"
              className={t.id === "cancel" || t.id === "delete" ? styles.dangerBtn : styles.secondaryBtn}
              onClick={() => onSelectTask(t.id)}
            >
              {taskIcon(t.id)}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
