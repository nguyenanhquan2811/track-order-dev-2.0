import Link from "next/link";
import type { OrderActionTask } from "@/modules/orders/domain/orderDetailActions";
import { classifyOrderDetailTasks, taskHref } from "./orderDetailV9";
import styles from "./orderDetailUx.module.css";
import ReceiptOrder, { UnReciptOrder } from "../receipt_order";

export function OrderDetailTaskMenu({ orderId, returnTo, tasks, mobile = false, onSelect, version, actorId, canClaimDelivery = false, canUnclaimDelivery = false, preferDispatch = false }: {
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
}) {
  const { primary, secondary } = classifyOrderDetailTasks(tasks, { preferDispatch });
  const claim = canClaimDelivery && version !== undefined && actorId !== undefined
    ? <ReceiptOrder orderId={orderId} userId={actorId} version={version} /> : null;
  const unclaim = canUnclaimDelivery && version !== undefined && actorId !== undefined
    ? <UnReciptOrder orderId={orderId} version={version} userId={actorId} returnToUrl={returnTo} /> : null;
  if (!primary && secondary.length === 0 && !claim && !unclaim) return null;
  const hasPrimary = Boolean(primary || claim);
  const hasChoices = secondary.length > 0 || Boolean(unclaim || (claim && primary));
  const danger = secondary.filter(({ id }) => id === "cancel" || id === "delete");
  const other = secondary.filter((task) => !danger.includes(task));
  function taskLink(task: OrderActionTask, className?: string) {
    return (
      <Link key={task.id} href={taskHref(orderId, returnTo, task.id)} className={className} prefetch={false}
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
    {primary && claim}
    {other.map((task) => taskLink(task, mobile ? undefined : styles.secondaryBtn))}
    {(danger.length > 0 || unclaim) && <details className={styles.v9Danger}>
      <summary>Vùng nguy hiểm</summary>
      {unclaim}
      {danger.map((task) => taskLink(task))}
    </details>}
  </>;
  return (
    <div className={mobile ? styles.v9MobileBar : styles.v9Actions} aria-label="Thao tác đơn hàng">
      {!mobile && <strong>Thao tác đơn hàng</strong>}
      {!mobile && hasPrimary && <small>Bước tiếp theo</small>}
      {mobile && hasChoices && <details className={`${styles.v9More} ${!hasPrimary ? styles.v9MoreOnly : ""}`}>
        <summary aria-label={hasPrimary ? "Thao tác khác" : "Thao tác đơn hàng"}>{hasPrimary ? "•••" : "Thao tác đơn hàng"}</summary>
        <div className={styles.v9Menu}>{choices}</div>
      </details>}
      {(primary && taskLink(primary, styles.primaryBtn)) ?? claim}
      {!mobile && choices}
    </div>
  );
}
