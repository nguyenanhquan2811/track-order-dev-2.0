"use client";

import { useRef } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { CopyButton } from "@/shared/components/CopyButton";
import GenerateTrackingLinkButton from "@/modules/tracking/client/GenerateTrackingLinkButton";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { ProductionFeedback } from "../production/ProductionFeedback";
import { productionStageLabel } from "../production/productionPresentation";
import { OrderActionsWorkspace } from "./OrderActionsWorkspace";
import { OrderDetailView } from "./OrderDetailView";
import { OrderHistoryDrawer } from "./OrderHistoryDrawer";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

export function OrderDetailFrame({ ctx, showActions }: { ctx: FoundContext; showActions: boolean }) {
  const requestExitRef = useRef<((href: string) => void) | null>(null);
  const { order, returnTo, productionDetail, productionPresentation } = ctx;
  const path = `/orders/${order.id}`;
  const query = new URLSearchParams();
  if (returnTo !== "/orders") query.set("returnTo", returnTo);
  const detailHref = query.size ? `${path}?${query}` : path;
  query.set("view", "actions");
  const actionsHref = `${path}?${query}`;
  const canOpenActions = ctx.tasks.length > 0;
  const showOpenActions = !showActions && canOpenActions;
  const backLabel = /^\/tasks(?:[?#]|$)/.test(returnTo) ? "Công việc của tôi"
    : ctx.fromDashboard ? "Về Giám sát vận hành"
    : /^\/orders\/production(?:[?#]|$)/.test(returnTo) ? "Hàng chờ sản xuất" : "Đơn hàng";
  const subtitle = productionDetail?.case
    ? `Sản xuất: ${productionStageLabel[productionDetail.stage]}`
    : `Hạn ${formatDateTime(order.slaDeadline)}`;

  return (
    <div className={styles.shell}>
      <div className={showOpenActions ? `${styles.wrap} ${styles.withMobileActions}` : styles.wrap}>
        <nav className={styles.crumb} aria-label="Điều hướng đơn hàng">
          {showActions ? (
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
        {!showActions && <ProductionFeedback key={order.id} orderId={order.id} />}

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
            {showActions ? (
              <button type="button" className={styles.primaryBtn} onClick={() => requestExitRef.current?.(detailHref)}>
                <ArrowLeft size={17} aria-hidden="true" /> Về chi tiết
              </button>
            ) : canOpenActions && (
              <Link href={actionsHref} className={`${styles.primaryBtn} ${styles.desktopOnly}`} prefetch={false}>
                Xử lý đơn <ArrowRight size={17} aria-hidden="true" />
              </Link>
            )}
          </div>
        </header>

        {showActions ? (
          <OrderActionsWorkspace key={order.id} ctx={ctx} detailHref={detailHref} requestExitRef={requestExitRef} />
        ) : <OrderDetailView ctx={ctx} />}
        {!showActions && !canOpenActions && <div className={styles.bottomClearance} />}
      </div>

      {showOpenActions && (
        <footer className={`${styles.foot} ${styles.mobileOnly} ${styles.mobileActionsFooter}`}>
          <div className={`${styles.footRow} ${styles.mobileModeSwitch}`}>
            <Link href={actionsHref} className={styles.primaryBtn} prefetch={false}>
              Xử lý đơn <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
        </footer>
      )}
    </div>
  );
}
