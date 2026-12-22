"use client";

import { AlertTriangle } from "lucide-react";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import { taskIcon } from "./orderActionShared";
import styles from "../orderDetailUx.module.css";

export function MutationReadbackAlert() {
  return (
    <section role="alert">
      <h2>Chưa xác nhận được kết quả lưu</h2>
      <p>Tải lại đơn để kiểm tra trước khi tiếp tục.</p>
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
        <p className={styles.flag}>Không có thao tác khả dụng ở trạng thái này.</p>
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
        <div className={styles.inlineActionRow}>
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
        <p className={styles.flag}>Chọn thao tác cần thực hiện:</p>
        <div className={styles.inlineActionRow}>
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
