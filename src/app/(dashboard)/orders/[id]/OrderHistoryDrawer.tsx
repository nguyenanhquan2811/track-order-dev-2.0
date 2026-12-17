"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { History, X } from "lucide-react";
import OrderTimeline from "@/shared/components/order/OrderTimeline";
import { formatDateTime } from "@/shared/utils/dateTime";
import styles from "./orderDetailUx.module.css";

type OrderTimelineProps = React.ComponentProps<typeof OrderTimeline>;

interface OrderHistoryDrawerProps {
  orderCode: string;
  createdAt: Date;
  statusLogs: OrderTimelineProps["statusLogs"];
  statusLabels?: OrderTimelineProps["statusLabels"];
  productionEvents?: OrderTimelineProps["productionEvents"];
}

export function OrderHistoryDrawer({
  orderCode,
  createdAt,
  statusLogs,
  statusLabels,
  productionEvents,
}: OrderHistoryDrawerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pushedHistoryRef = useRef(false);

  const closeDrawer = useCallback((fromPopState = false) => {
    setOpen(false);
    if (dialogRef.current?.open) {
      dialogRef.current.close();
    }
    if (!fromPopState && pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      window.history.back();
    }
    window.requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }

    if (!pushedHistoryRef.current) {
      window.history.pushState({ ...(window.history.state ?? {}), orderHistoryDrawer: true }, "");
      pushedHistoryRef.current = true;
    }

    const onPopState = () => {
      if (pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        closeDrawer(true);
      }
    };

    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, [closeDrawer, open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={styles.plainBtn}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <History size={18} />
        <span>Lịch sử</span>
      </button>

      {open && (
        <dialog
          ref={dialogRef}
          className={styles.histDialog}
          aria-labelledby="order-history-drawer-title"
          onCancel={(event) => {
            event.preventDefault();
            closeDrawer();
          }}
          onClick={(event) => {
            if (event.target === dialogRef.current) {
              closeDrawer();
            }
          }}
        >
          <div className={styles.histHeader}>
            <h2 id="order-history-drawer-title">Lịch sử cập nhật</h2>
            <button
              type="button"
              className={styles.plainBtn}
              onClick={() => closeDrawer()}
              aria-label="Đóng lịch sử"
            >
              <X size={18} />
              <span>Đóng</span>
            </button>
          </div>
          <div className={styles.histBody}>
            <p className={styles.heroSub} style={{ marginTop: 0, marginBottom: 14 }}>
              {orderCode} · Tạo lúc {formatDateTime(createdAt)} · Mới nhất trước
            </p>
            <OrderTimeline
              embedded
              statusLogs={statusLogs}
              statusLabels={statusLabels}
              productionEvents={productionEvents}
            />
          </div>
        </dialog>
      )}
    </>
  );
}
