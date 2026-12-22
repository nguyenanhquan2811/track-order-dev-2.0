"use client";

import { useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import type { OrderActionTask } from "@/modules/orders/domain/orderDetailActions";
import { classifyOrderDetailTasks, taskDescription, taskHref } from "./orderDetailV9";
import styles from "./orderDetailUx.module.css";
import ReceiptOrder, { UnReciptOrder } from "../receipt_order";

export function OrderDetailTaskMenu({ orderId, returnTo, tasks, mobile = false, onSelect, version, actorId, canClaimDelivery = false, canUnclaimDelivery = false, preferDispatch = false, showDispatchAction = false }: {
  orderId: number;
  returnTo: string;
  tasks: readonly OrderActionTask[];
  mobile?: boolean;
  onSelect?: (task: OrderActionTask) => void;
  version?: number;
  actorId?: number;
  canClaimDelivery?: boolean;
  canUnclaimDelivery?: boolean;
  preferDispatch?: boolean;
  showDispatchAction?: boolean;
}) {
  const moreRef = useRef<HTMLDetailsElement>(null);
  const closeMore = useCallback(() => {
    const details = moreRef.current;
    if (!details || !details.open) return;
    details.open = false;
    details.querySelector("summary")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!mobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && moreRef.current?.open) {
        event.preventDefault();
        closeMore();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeMore, mobile]);

  const { primary, secondary } = classifyOrderDetailTasks(tasks, { preferDispatch, showDispatchAction });
  const claim = canClaimDelivery && version !== undefined && actorId !== undefined
    ? <ReceiptOrder orderId={orderId} userId={actorId} version={version} /> : null;
  const unclaim = canUnclaimDelivery && version !== undefined && actorId !== undefined
    ? <UnReciptOrder orderId={orderId} version={version} userId={actorId} returnToUrl={returnTo} /> : null;
  if (!primary && secondary.length === 0 && !claim && !unclaim) return null;
  const hasPrimary = Boolean(primary || claim);
  const hasChoices = secondary.length > 0 || Boolean(unclaim || (claim && primary));
  const danger = secondary.filter(({ id }) => id === "cancel" || id === "delete");
  const other = secondary.filter((task) => !danger.includes(task));
  function taskLink(task: OrderActionTask, className?: string, withDescription = false) {
    const desc = withDescription ? taskDescription(task.id) : undefined;
    return (
      <Link key={task.id} href={taskHref(orderId, returnTo, task.id)} className={className} data-desc={desc} prefetch={false}
        onClick={(event) => {
          if (!onSelect || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          const group = event.currentTarget.closest("details");
          const menu = group?.parentElement?.closest("details") ?? group;
          menu?.querySelector("summary")?.focus({ preventScroll: true });
          if (group) group.open = false;
          if (menu) menu.open = false;
          onSelect(task);
        }}>
        {task.label}{task !== primary && task.blocked ? " · Cần bổ sung" : ""}
      </Link>
    );
  }
  const choices = <>
    {primary && claim && <div className={styles.v9ClaimSlot}>{claim}</div>}
    {other.map((task) => taskLink(task, styles.v9Choice, true))}
    {(danger.length > 0 || unclaim) && <details className={styles.v9Danger}>
      <summary>Vùng nguy hiểm</summary>
      <div className={styles.v9DangerBody}>
        {unclaim}
        {danger.map((task) => taskLink(task, styles.v9Choice, true))}
      </div>
    </details>}
  </>;
  return (
    <div
      className={mobile ? styles.v9MobileBar : styles.v9Actions}
      aria-label="Thao tác đơn hàng"
      data-bottom-action-bar={mobile ? "" : undefined}
    >
      {!mobile && <strong>Thao tác đơn hàng</strong>}
      {!mobile && hasPrimary && <small>Bước tiếp theo</small>}
      {mobile && hasChoices && <details ref={moreRef} className={`${styles.v9More} ${!hasPrimary ? styles.v9MoreOnly : ""}`}>
        <summary aria-label={hasPrimary ? "Thao tác khác" : "Thao tác đơn hàng"}>{hasPrimary ? "•••" : "Thao tác đơn hàng"}</summary>
        <div className={styles.v9MenuBackdrop} aria-hidden="true" onClick={closeMore} />
        <div className={styles.v9Menu}>
          <div className={styles.v9MenuHeader}>
            <span>Thao tác đơn hàng</span>
            <button type="button" className={styles.iconBtn} aria-label="Đóng" onClick={closeMore}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          {choices}
        </div>
      </details>}
      {(primary && taskLink(primary, styles.primaryBtn)) ?? claim}
      {!mobile && choices}
    </div>
  );
}
