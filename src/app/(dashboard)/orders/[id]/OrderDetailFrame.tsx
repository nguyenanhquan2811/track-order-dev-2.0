"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { OrderStatus } from "@prisma/client";
import { CopyButton } from "@/shared/components/CopyButton";
import GenerateTrackingLinkButton from "@/modules/tracking/client/GenerateTrackingLinkButton";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { ProductionFeedback } from "../production/ProductionFeedback";
import { productionStageLabel } from "../production/productionPresentation";
import { isTaskReturnHref } from "./orderDetailNavigation";
import { OrderDetailTaskMenu } from "./OrderDetailTaskMenu";
import { OrderActionOverlay } from "./OrderActionOverlay";
import { loadOrderActionContext } from "./orderDetailActions";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import type { OrderActionTask } from "@/modules/orders/domain/orderDetailActions";
import { OrderActionsWorkspace } from "./OrderActionsWorkspace";
import { OrderDetailView } from "./OrderDetailView";
import { OrderHistoryDrawer } from "./OrderHistoryDrawer";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

const WIDE_OVERLAY_TASKS = new Set(["payment_ops", "legacy_payment", "supplier", "stock", "dispatch", "finish"]);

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

export function OrderDetailFrame({ ctx, showActions }: { ctx: FoundContext; showActions: boolean }) {
  const requestExitRef = useRef<((href: string) => void) | null>(null);
  const pendingLoad = useRef<symbol | null>(null);
  const [actions, setActions] = useState(() => initialActions(ctx, showActions));
  // Order version tracks writes, not actor permissions or the navigation context.
  if (actions.source !== ctx || actions.showActions !== showActions) {
    // Photo uploads refresh the server tree. Keep the mounted draft, never the
    // old authorization: hide it until the action context is read back.
    const directSelection = actions.loaded?.defaultTaskSelection;
    const keepSheet = !ctx.deliveryReadOnly && showActions === actions.showActions && actions.isOpen && actions.loaded &&
      (!showActions || (directSelection?.kind === "selected" && directSelection.taskId !== "supplier" &&
        ((ctx.defaultTaskSelection.kind === "selected" && ctx.defaultTaskSelection.taskId === directSelection.taskId) ||
          (ctx.defaultTaskSelection.kind === "unavailable" && ctx.defaultTaskSelection.requestedTask === directSelection.taskId)))) &&
      actions.source.actorId === ctx.actorId && actions.source.order.id === ctx.order.id &&
      actions.source.returnTo === ctx.returnTo;
    setActions(keepSheet ? { ...actions, source: ctx, status: "revalidating" } : initialActions(ctx, showActions));
  }
  const { order, returnTo, productionDetail, productionPresentation } = ctx;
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
  const isSheetOpen = !ctx.deliveryReadOnly && actions.loaded !== null && actions.isOpen;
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
    // Coalesce consecutive RSC updates before issuing another server action.
    const timer = window.setTimeout(() => void loadTask(id), 0);
    return () => window.clearTimeout(timer);
  }, [ctx, isSheetOpen, actions.status, selection, loadTask]);

  const exitToDetail = useCallback(() => {
    pendingLoad.current = null;
    setActions((current) => ({ ...current, isOpen: false, loaded: null, status: "idle" }));
  }, []);

  const backLabel = isTaskReturnHref(returnTo) ? "Công việc của tôi"
    : ctx.fromDashboard ? "Về Giám sát vận hành"
      : /^\/orders\/production(?:[?#]|$)/.test(returnTo) ? "Hàng chờ sản xuất"
        : /^\/audit(?:[?#]|$)/.test(returnTo) ? "Lịch sử thay đổi"
          : /^\/payments\/review(?:[?#]|$)/.test(returnTo) ? "Duyệt thanh toán"
            : "Đơn hàng";
  const subtitle = productionDetail?.case
    ? `Đợt ${productionDetail.case.cycle} · ${productionStageLabel[productionDetail.stage]} · Hạn ${formatDateTime(order.slaDeadline)}`
    : `Hạn ${formatDateTime(order.slaDeadline)}`;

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
            statusLabels={productionPresentation.logLabels}
            productionEvents={ctx.productionHistory ?? ctx.productionEvents}
          />
        </nav>
        <ProductionFeedback key={order.id} orderId={order.id} />
        {actions.status === "loading" && (
          <div className={styles.loadingBarCard} role="status">
            <span>Đang tải thao tác...</span>
            <div className={styles.loadingTrack} aria-hidden="true" />
          </div>
        )}
        {!isSheetOpen && actions.status === "error" && <ActionFeedback value={{ type: "error", text: "Không thể tải dữ liệu xử lý đơn. Vui lòng thử lại." }} onDismiss={() => setActions((current) => ({ ...current, status: "idle" }))} />}

        <header className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.heroTitleRow}>
              <span className={styles.bh}><h1>{order.orderCode}</h1></span>
              <span className={styles.pill} style={{
                backgroundColor: STATUS_COLORS[order.orderStatus],
                color: STATUS_TEXT_COLORS[order.orderStatus],
              }}>
                {STATUS_LABELS[order.orderStatus]}
              </span>
            </div>
            <p className={styles.heroSub}>{order.customerName} · {subtitle}</p>
          </div>
          <div className={styles.quick}>
            <CopyButton text={order.orderCode} label="Copy mã đơn" copiedLabel="Đã copy mã"
              title={`Sao chép mã ${order.orderCode}`} ariaLabel={`Sao chép mã ${order.orderCode}`}
              className={styles.secondaryBtn} />
            {ctx.canManageTracking && <GenerateTrackingLinkButton orderCode={order.orderCode} className={styles.secondaryBtn} />}
          </div>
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

      {isSheetOpen && activeActionCtx &&
        <OrderActionOverlay
          title={`Xử lý đơn · ${order.orderCode}`}
          subtitle={order.customerName}
          wide={isWideOverlay}
          closeHref={detailHref}
          onRequestClose={() => requestExitRef.current?.(detailHref)}
          onSubmitCapture={(event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement) || form.method.toLowerCase() !== "get" || !form.elements.namedItem("ncc")) return;
            const url = new URL(form.action, window.location.origin);
            if (url.origin !== window.location.origin || url.pathname !== path) return;
            event.preventDefault();
            const params = new URLSearchParams();
            for (const [key, value] of new FormData(form)) if (typeof value === "string") params.append(key, value);
            params.set("view", "actions"); params.set("task", "supplier");
            if (returnTo !== "/orders") params.set("returnTo", returnTo);
            requestExitRef.current?.(`${url.pathname}?${params}`);
          }}
          onClickCapture={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const anchor = (event.target as Element).closest("a");
            if (!anchor) return;
            const url = new URL(anchor.href, window.location.origin);
            if (url.origin !== window.location.origin || url.pathname !== path || (!url.searchParams.has("ncc") && !url.searchParams.has("nccAfter"))) return;
            event.preventDefault();
            event.stopPropagation();
            url.searchParams.set("view", "actions"); url.searchParams.set("task", "supplier");
            if (returnTo !== "/orders") url.searchParams.set("returnTo", returnTo);
            requestExitRef.current?.(`${url.pathname}${url.search}${url.hash}`);
          }}>

          {actions.status === "revalidating" && (
            <div className={styles.loadingBarCard} role="status">
              <span>Đang cập nhật dữ liệu đơn…</span>
              <div className={styles.loadingTrack} aria-hidden="true" />
            </div>
          )}
          {actions.status === "error" && <button type="button" className={styles.secondaryBtn} onClick={() => setActions((current) => ({ ...current, status: "revalidating" }))}>Không tải được dữ liệu. Thử lại</button>}
          <div data-workspace hidden={actions.status !== "idle"}>
            <OrderActionsWorkspace key={`${ctx.actorId}:${order.id}:${returnTo}`} ctx={activeActionCtx} detailHref={detailHref} requestExitRef={requestExitRef} onExitToDetail={exitToDetail} />
          </div>
        </OrderActionOverlay>}
    </div>
  );
}
