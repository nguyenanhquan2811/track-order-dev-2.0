"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { CopyButton } from "@/shared/components/CopyButton";
import GenerateTrackingLinkButton from "@/modules/tracking/client/GenerateTrackingLinkButton";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { ProductionFeedback } from "../production/ProductionFeedback";
import { productionStageLabel } from "../production/productionPresentation";
import { isTaskReturnHref } from "./orderDetailNavigation";
import { loadOrderActionContext } from "./orderDetailActions";
import { OrderActionsWorkspace } from "./OrderActionsWorkspace";
import { OrderDetailView } from "./OrderDetailView";
import { OrderHistoryDrawer } from "./OrderHistoryDrawer";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

type ActionsState = {
  source: FoundContext;
  showActions: boolean;
  isOpen: boolean;
  loaded: FoundContext | null;
  status: "idle" | "loading" | "error";
};

function initialActions(ctx: FoundContext, showActions: boolean): ActionsState {
  return {
    source: ctx,
    showActions,
    isOpen: showActions,
    loaded: null,
    status: "idle",
  };
}

export function OrderDetailFrame({ ctx, showActions }: { ctx: FoundContext; showActions: boolean }) {
  const requestExitRef = useRef<((href: string) => void) | null>(null);
  const pendingLoad = useRef<symbol | null>(null);
  const [actions, setActions] = useState(() => initialActions(ctx, showActions));
  // Order version tracks writes, not actor permissions or the navigation context.
  if (actions.source !== ctx || actions.showActions !== showActions) {
    setActions(initialActions(ctx, showActions));
  }
  const { order, returnTo, productionDetail, productionPresentation } = ctx;
  const path = `/orders/${order.id}`;
  const query = new URLSearchParams();
  if (returnTo !== "/orders") query.set("returnTo", returnTo);
  const detailHref = query.size ? `${path}?${query}` : path;
  query.set("view", "actions");
  const actionsHref = `${path}?${query}`;
  const canOpenActions = ctx.tasks.length > 0;
  const activeActionCtx = showActions ? ctx : actions.loaded;
  const isActionsView = actions.isOpen && activeActionCtx !== null;
  const isLoadingActions = actions.status === "loading";
  const showOpenActions = !isActionsView && canOpenActions;

  // Invalidate on commit/unmount before a stale response can touch state or history.
  useLayoutEffect(() => () => {
    pendingLoad.current = null;
  }, [ctx, showActions]);

  const openActions = useCallback(async () => {
    if (!canOpenActions || pendingLoad.current) return;
    if (activeActionCtx) {
      setActions((current) => ({ ...current, isOpen: true }));
      window.history.replaceState(window.history.state, "", actionsHref);
      return;
    }
    const request = Symbol();
    pendingLoad.current = request;
    setActions((current) => ({ ...current, status: "loading" }));
    try {
      const loaded = await loadOrderActionContext(order.id, returnTo);
      if (pendingLoad.current !== request) return;
      if (!loaded || loaded.actorId !== ctx.actorId || loaded.order.id !== order.id || loaded.returnTo !== returnTo) {
        setActions((current) => ({ ...current, status: "error" }));
        return;
      }
      setActions((current) => ({ ...current, loaded, isOpen: true, status: "idle" }));
      window.history.replaceState(window.history.state, "", actionsHref);
    } catch {
      if (pendingLoad.current === request) {
        setActions((current) => ({ ...current, status: "error" }));
      }
    } finally {
      if (pendingLoad.current === request) pendingLoad.current = null;
    }
  }, [activeActionCtx, actionsHref, canOpenActions, ctx.actorId, order.id, returnTo]);

  const exitToDetail = useCallback(() => {
    setActions((current) => ({ ...current, isOpen: false }));
    window.history.replaceState(window.history.state, "", detailHref);
  }, [detailHref]);

  const backLabel = isTaskReturnHref(returnTo) ? "Công việc của tôi"
    : ctx.fromDashboard ? "Về Giám sát vận hành"
    : /^\/orders\/production(?:[?#]|$)/.test(returnTo) ? "Hàng chờ sản xuất" : "Đơn hàng";
  const subtitle = productionDetail?.case
    ? `Sản xuất: ${productionStageLabel[productionDetail.stage]}`
    : `Hạn ${formatDateTime(order.slaDeadline)}`;

  return (
    <div className={styles.shell}>
      <div className={showOpenActions ? `${styles.wrap} ${styles.withMobileActions}` : styles.wrap}>
        <nav className={styles.crumb} aria-label="Điều hướng đơn hàng">
          {isActionsView ? (
            <button type="button" className={`${styles.plainBtn} ${styles.crumbBack}`} onClick={() => requestExitRef.current?.(returnTo)}>
              <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
            </button>
          ) : (
            <Link href={returnTo} className={`${styles.plainBtn} ${styles.crumbBack}`} prefetch={false}>
              <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
            </Link>
          )}
          <OrderHistoryDrawer
            orderCode={order.orderCode}
            createdAt={order.createdAt}
            statusLogs={order.statusLogs}
            statusLabels={productionPresentation.logLabels}
            productionEvents={ctx.productionHistory ?? ctx.productionEvents}
          />
        </nav>
        {!isActionsView && <ProductionFeedback key={order.id} orderId={order.id} />}
        {actions.status === "error" && !isActionsView && (
          <ActionFeedback
            value={{ type: "error", text: "Không thể tải dữ liệu xử lý đơn. Vui lòng thử lại." }}
            onDismiss={() => setActions((current) => ({ ...current, status: "idle" }))}
          />
        )}

        <header className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.heroTitleRow}>
              <span className={styles.bh}><h1>{order.orderCode}</h1></span>
              <span className={styles.pill} style={{
                backgroundColor: STATUS_COLORS[order.orderStatus],
                color: STATUS_TEXT_COLORS[order.orderStatus],
              }}>
                {productionPresentation.statusLabel ?? STATUS_LABELS[order.orderStatus]}
              </span>
            </div>
            <p className={styles.heroSub}>{order.customerName} · {subtitle}</p>
          </div>
          <div className={styles.quick}>
            <CopyButton text={order.orderCode} label="Copy mã đơn" copiedLabel="Đã copy mã"
              title={`Sao chép mã ${order.orderCode}`} ariaLabel={`Sao chép mã ${order.orderCode}`}
              className={styles.secondaryBtn} />
            {ctx.canManageTracking && <GenerateTrackingLinkButton orderCode={order.orderCode} className={styles.secondaryBtn} />}
            {isActionsView ? (
              <button type="button" className={styles.primaryBtn} onClick={() => requestExitRef.current?.(detailHref)}>
                <ArrowLeft size={17} aria-hidden="true" /> Về chi tiết
              </button>
            ) : canOpenActions && (
              <button
                type="button"
                className={`${styles.primaryBtn} ${styles.desktopOnly}`}
                onClick={() => void openActions()}
                disabled={isLoadingActions}
              >
                {isLoadingActions ? "Đang tải..." : <>Xử lý đơn <ArrowRight size={17} aria-hidden="true" /></>}
              </button>
            )}
          </div>
        </header>

        <div hidden={isActionsView}>
          <OrderDetailView ctx={ctx} />
        </div>
        {activeActionCtx && (
          <div hidden={!isActionsView}>
            <OrderActionsWorkspace
              key={`${ctx.actorId}:${order.id}:${returnTo}`}
              ctx={activeActionCtx}
              detailHref={detailHref}
              requestExitRef={requestExitRef}
              onExitToDetail={exitToDetail}
            />
          </div>
        )}
        {!isActionsView && !canOpenActions && <div className={styles.bottomClearance} />}
      </div>

      {showOpenActions && (
        <footer className={`${styles.foot} ${styles.mobileOnly} ${styles.mobileActionsFooter}`}>
          <div className={`${styles.footRow} ${styles.mobileModeSwitch}`}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void openActions()}
              disabled={isLoadingActions}
            >
              {isLoadingActions ? "Đang tải..." : <>Xử lý đơn <ArrowRight size={17} aria-hidden="true" /></>}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
