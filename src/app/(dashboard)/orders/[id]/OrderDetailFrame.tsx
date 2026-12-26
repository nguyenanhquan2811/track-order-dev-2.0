"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, Copy } from "lucide-react";
import { OrderStatus } from "@prisma/client";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import GenerateTrackingLinkButton from "@/modules/tracking/client/GenerateTrackingLinkButton";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { ProductionFeedback } from "../production/ProductionFeedback";
import { productionTrackLabel } from "@/modules/orders/productionStageLabels";
import { isTaskReturnHref } from "./orderDetailNavigation";
import { OrderDetailTaskMenu } from "./OrderDetailTaskMenu";
import { OrderActionOverlay } from "./OrderActionOverlay";
import { loadOrderActionContext } from "./orderDetailActions";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import type { OrderActionTask } from "@/modules/orders/domain/orderDetailActions";
import { OrderActionsWorkspace } from "./OrderActionsWorkspace";
import { OrderDetailView } from "./OrderDetailView";
import { OrderHistoryDrawer } from "./OrderHistoryDrawer";
import { OrderComplaintsDrawer } from "./complaints/OrderComplaintsDrawer";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

const WIDE_OVERLAY_TASKS = new Set(["payment_ops", "legacy_payment", "stock", "dispatch", "finish", "pickup"]);

type ActionsState = {
  source: FoundContext;
  showActions: boolean;
  isOpen: boolean;
  loaded: FoundContext | null;
  status: "idle" | "loading" | "error" | "revalidating";
};

function initialActions(ctx: FoundContext, showActions: boolean): ActionsState {
  return {
    source: ctx,
    showActions,
    isOpen: showActions,
    loaded: showActions ? ctx : null,
    status: "idle",
  };
}

function OrderCodeCopyBadge({ orderCode }: { orderCode: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(orderCode);
    } catch {
      const textArea = document.createElement("textarea");
      textArea.value = orderCode;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
    }
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`${styles.bh} ${copied ? styles.bhCopied : ""}`}
      title={copied ? "Đã copy mã đơn" : `Sao chép mã ${orderCode}`}
      aria-label={copied ? "Đã copy mã đơn" : `Sao chép mã ${orderCode}`}
    >
      <h1>{orderCode}</h1>
      <span className={styles.bhFeedback} aria-hidden="true">
        {copied ? (
          <>
            <Check size={15} strokeWidth={2.5} />
            <span>Đã copy</span>
          </>
        ) : (
          <>
            <Copy size={15} strokeWidth={2} />
            <span>Copy</span>
          </>
        )}
      </span>
      <span className={styles.srOnly} role="status" aria-live="polite">
        {copied ? "Đã copy mã đơn" : ""}
      </span>
    </button>
  );
}

export function OrderDetailFrame({ ctx, showActions }: { ctx: FoundContext; showActions: boolean }) {
  const requestExitRef = useRef<((href: string) => void) | null>(null);
  const pendingLoad = useRef<symbol | null>(null);
  const canOpenWorkspace = !ctx.deliveryReadOnly || ctx.tasks.length > 0;
  const [actions, setActions] = useState(() => initialActions(ctx, showActions));
  if (actions.source !== ctx || actions.showActions !== showActions) {
    const directSelection = actions.loaded?.defaultTaskSelection;
    const keepSheet = canOpenWorkspace && showActions === actions.showActions && actions.isOpen && actions.loaded &&
      (!showActions || (directSelection?.kind === "selected" &&
        ((ctx.defaultTaskSelection.kind === "selected" && ctx.defaultTaskSelection.taskId === directSelection.taskId) ||
          (ctx.defaultTaskSelection.kind === "unavailable" && ctx.defaultTaskSelection.requestedTask === directSelection.taskId)))) &&
      actions.source.actorId === ctx.actorId && actions.source.order.id === ctx.order.id &&
      actions.source.returnTo === ctx.returnTo;
    setActions(keepSheet ? { ...actions, source: ctx, status: "revalidating" } : initialActions(ctx, showActions));
  }
  const { order, returnTo, productionDetail } = ctx;
  const path = `/orders/${order.id}`;
  const query = new URLSearchParams();
  if (returnTo !== "/orders") query.set("returnTo", returnTo);
  const detailHref = query.size ? `${path}?${query}` : path;
  const canOpenActions = ctx.tasks.length > 0;
  const canShowDispatchAction = Boolean(ctx.deliveryCapabilities?.canEditDispatchNote);
  const preferDispatch =
    canShowDispatchAction &&
    order.orderStatus === OrderStatus.PREPARED &&
    order.deliveryPersonId === null &&
    ctx.deliveryCapabilities.canAssignAnyDriver;
  const activeActionCtx = actions.loaded;
  const isSheetOpen = canOpenWorkspace && actions.loaded !== null && actions.isOpen;
  useLoadingScope(actions.status === "loading", "Đang tải thao tác…");
  useLoadingScope(actions.status === "revalidating", "Đang cập nhật dữ liệu đơn…");
  const isWideOverlay =
    activeActionCtx?.defaultTaskSelection?.kind === "selected" &&
    WIDE_OVERLAY_TASKS.has(activeActionCtx.defaultTaskSelection.taskId);

  useLayoutEffect(() => () => { pendingLoad.current = null; }, [ctx, showActions]);
  const loadTask = useCallback(async (taskId: string) => {
    if (pendingLoad.current) return;
    const request = Symbol();
    pendingLoad.current = request;
    try {
      const loaded = await loadOrderActionContext(order.id, returnTo);
      if (pendingLoad.current !== request) return;
      if (!loaded || loaded.actorId !== ctx.actorId || loaded.order.id !== order.id || loaded.returnTo !== returnTo) {
        setActions((current) => ({ ...current, status: "error" }));
        return;
      }
      const task = loaded.tasks.find((candidate) => candidate.id === taskId);
      const selection = task
        ? { kind: "selected" as const, taskId: task.id }
        : { kind: "unavailable" as const, requestedTask: taskId };
      setActions((current) => ({ ...current, loaded: { ...loaded, defaultTaskSelection: selection }, isOpen: true, status: "idle" }));
    } catch {
      if (pendingLoad.current === request) setActions((current) => ({ ...current, status: "error" }));
    } finally {
      if (pendingLoad.current === request) pendingLoad.current = null;
    }
  }, [ctx.actorId, order.id, returnTo]);

  const openTask = (task: OrderActionTask) => {
    if (pendingLoad.current) return;
    setActions((current) => ({ ...current, status: "loading" }));
    void loadTask(task.id);
  };
  const selection = actions.loaded?.defaultTaskSelection;
  useEffect(() => {
    if (!isSheetOpen || actions.status !== "revalidating") return;
    if (selection?.kind !== "selected" && selection?.kind !== "unavailable") return;
    const id = selection.kind === "selected" ? selection.taskId : selection.requestedTask;
    const timer = window.setTimeout(() => void loadTask(id), 0);
    return () => window.clearTimeout(timer);
  }, [ctx, isSheetOpen, actions.status, selection, loadTask]);

  const exitToDetail = useCallback(() => {
    pendingLoad.current = null;
    setActions((current) => ({ ...current, isOpen: false, loaded: null, status: "idle" }));
  }, []);

  const backLabel = isTaskReturnHref(returnTo) ? "Công việc của tôi"
    : ctx.fromDashboard ? "Về Giám sát vận hành"
      : /^\/audit(?:[?#]|$)/.test(returnTo) ? "Lịch sử thay đổi"
        : /^\/payments\/review(?:[?#]|$)/.test(returnTo) ? "Duyệt thanh toán"
          : "Đơn hàng";
  const subtitle =
    productionDetail?.stage === "CUT_ORDER_CREATED" && productionDetail.nextTrack
      ? `Hướng: ${productionTrackLabel[productionDetail.nextTrack]} · Hạn ${formatDateTime(order.slaDeadline)}`
      : `Hạn ${formatDateTime(order.slaDeadline)}`;

  const complaints = order.complaints ?? [];
  const createComplaintTask = ctx.tasks.find((task) => task.id === "create_complaint");
  const showComplaintsButton =
    order.parentOrderId == null &&
    Boolean(ctx.canViewComplaints) &&
    complaints.length > 0;
  const childSourceComplaintHref =
    order.parentOrderId != null && order.sourceComplaint
      ? `/orders/${order.parentOrderId}/complaints/${order.sourceComplaint.id}?returnTo=${encodeURIComponent(detailHref)}`
      : null;
  const hasQuickActions = showComplaintsButton || Boolean(childSourceComplaintHref) || Boolean(ctx.canManageTracking);

  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        <nav className={styles.crumb} aria-label="Điều hướng đơn hàng">
          <ReturnLink href={returnTo} className={`${styles.plainBtn} ${styles.crumbBack}`} prefetch={false}>
            <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
          </ReturnLink>
          <OrderHistoryDrawer
            orderCode={order.orderCode}
            createdAt={order.createdAt}
            statusLogs={order.statusLogs}
          />
        </nav>
        <ProductionFeedback key={order.id} orderId={order.id} />
        {!isSheetOpen && actions.status === "error" && (
          <ActionFeedback
            value={{ type: "error", text: "Không thể tải dữ liệu xử lý đơn. Vui lòng thử lại." }}
            onDismiss={() => setActions((current) => ({ ...current, status: "idle" }))}
          />
        )}

        <header className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.heroTitleRow}>
              <OrderCodeCopyBadge orderCode={order.orderCode} />
              <span className={styles.pill} style={{
                backgroundColor: STATUS_COLORS[order.orderStatus],
                color: STATUS_TEXT_COLORS[order.orderStatus],
              }}>
                {STATUS_LABELS[order.orderStatus]}
              </span>
            </div>
            <p className={styles.heroSub}>{order.customerName} · {subtitle}</p>
          </div>
          {hasQuickActions && (
            <div className={styles.quick}>
              {showComplaintsButton && (
                <OrderComplaintsDrawer
                  orderId={order.id}
                  orderCode={order.orderCode}
                  customerName={order.customerName}
                  orderDetailHref={detailHref}
                  complaints={complaints}
                  canCreateComplaint={Boolean(ctx.canCreateComplaint && createComplaintTask)}
                  onRequestCreateComplaint={
                    createComplaintTask ? () => void openTask(createComplaintTask) : undefined
                  }
                />
              )}
              {childSourceComplaintHref && order.sourceComplaint && (
                <Link
                  href={childSourceComplaintHref}
                  className={styles.secondaryBtn}
                  prefetch={false}
                >
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>Phiếu {order.sourceComplaint.code}</span>
                </Link>
              )}
              {ctx.canManageTracking && (
                <GenerateTrackingLinkButton orderCode={order.orderCode} className={styles.secondaryBtn} />
              )}
            </div>
          )}
        </header>

        <div className={styles.v9DetailLayout}>
          <OrderDetailView ctx={ctx} />
          <OrderDetailTaskMenu
            orderId={order.id}
            returnTo={returnTo}
            tasks={ctx.tasks}
            onSelect={(task) => void openTask(task)}
            version={order.version}
            actorId={ctx.actorId}
            canClaimDelivery={ctx.canClaimDelivery}
            canUnclaimDelivery={ctx.canUnclaimDelivery}
            preferDispatch={preferDispatch}
            showDispatchAction={canShowDispatchAction}
          />
        </div>
        {!canOpenActions && <div className={styles.bottomClearance} />}
      </div>

      {(canOpenActions || ctx.canClaimDelivery || ctx.canUnclaimDelivery) && (
        <OrderDetailTaskMenu
          orderId={order.id}
          returnTo={returnTo}
          tasks={ctx.tasks}
          mobile onSelect={(task) => void openTask(task)}
          version={order.version}
          actorId={ctx.actorId}
          canClaimDelivery={ctx.canClaimDelivery}
          canUnclaimDelivery={ctx.canUnclaimDelivery}
          preferDispatch={preferDispatch}
          showDispatchAction={canShowDispatchAction}
        />
      )}

      {isSheetOpen && activeActionCtx && (
        <OrderActionOverlay
          title={`Xử lý đơn · ${order.orderCode}`}
          subtitle={order.customerName}
          wide={isWideOverlay}
          closeHref={detailHref}
          onRequestClose={() => requestExitRef.current?.(detailHref)}
        >
          {actions.status === "error" && (
            <button type="button" className={styles.secondaryBtn} onClick={() => setActions((current) => ({ ...current, status: "revalidating" }))}>
              Không tải được dữ liệu. Thử lại
            </button>
          )}
          <div data-workspace hidden={actions.status !== "idle"}>
            <OrderActionsWorkspace
              key={`${ctx.actorId}:${order.id}:${returnTo}`}
              ctx={activeActionCtx}
              detailHref={detailHref}
              requestExitRef={requestExitRef}
              onExitToDetail={exitToDetail}
            />
          </div>
        </OrderActionOverlay>
      )}
    </div>
  );
}
