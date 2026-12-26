"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { History, X } from "lucide-react";
import { formatDateTime } from "@/shared/utils/dateTime";
import { ComplaintTimeline, type ComplaintTimelineLogItem } from "./ComplaintTimeline";
import styles from "../orderDetailUx.module.css";

interface ComplaintHistoryDrawerProps {
  complaintCode: string;
  orderCode: string;
  createdAt: Date | string;
  logs: ComplaintTimelineLogItem[];
}

export function ComplaintHistoryDrawer({
  complaintCode,
  orderCode,
  createdAt,
  logs,
}: ComplaintHistoryDrawerProps) {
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
      window.history.pushState({ ...(window.history.state ?? {}), complaintHistoryDrawer: true }, "");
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
        <History size={18} aria-hidden="true" />
        <span>Lịch sử</span>
      </button>

      {open && (
        <dialog
          ref={dialogRef}
          className={styles.histDialog}
          aria-labelledby="complaint-history-drawer-title"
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
            <div>
              <h2 id="complaint-history-drawer-title">Lịch sử xử lý khiếu nại</h2>
              <span className={styles.histHeaderSub}>
                {complaintCode} · {orderCode} · Tạo lúc {formatDateTime(new Date(createdAt))} · Mới nhất trước
              </span>
            </div>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => closeDrawer()}
              aria-label="Đóng lịch sử"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <div className={styles.histBody}>
            <ComplaintTimeline logs={logs} />
          </div>
        </dialog>
      )}
    </>
  );
}
