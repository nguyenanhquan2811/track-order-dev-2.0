"use client";

import type { OrderActionTask } from "@/modules/orders/domain/orderDetailActions";
import styles from "../orderDetailUx.module.css";

type OrderActionFooterProps = {
  activeTask: OrderActionTask;
  label: string;
  disabled: boolean;
  onSubmit: (task: OrderActionTask) => void;
};

export function OrderActionFooter({
  activeTask,
  label,
  disabled,
  onSubmit,
}: OrderActionFooterProps) {
  return (
    <footer className={styles.foot}>
      <div className={`${styles.footRow} ${styles.workspaceSubmitRow}`}>
        <button
          type="button"
          className={activeTask.id === "cancel" ? styles.dangerBtn : styles.primaryBtn}
          disabled={disabled}
          onClick={() => onSubmit(activeTask)}
        >
          {label}
        </button>
      </div>
    </footer>
  );
}
