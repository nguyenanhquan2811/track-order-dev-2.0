"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Package } from "lucide-react";
import { productionStageLabel } from "../production/productionPresentation";
import { ProductionFeedback } from "../production/ProductionFeedback";
import { isTaskReturnHref } from "./orderDetailNavigation";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { ProductionOnlyActions } from "./ProductionOnlyActions";
import { OrderActionOverlay } from "./OrderActionOverlay";
import { loadProductionOnlyActionContext } from "./orderDetailActions";
import { taskHref } from "./orderDetailV9";
import type { OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import { WarehouseReceiptPhotosSection } from "./WarehouseReceiptPhotosSection";
import styles from "./orderDetailUx.module.css";

type ProductionOnlyContext = Extract<OrderDetailContextResult, { found: true; access: "production-only" }>;

function returnLabel(returnTo: string) {
  if (isTaskReturnHref(returnTo)) return "Công việc của tôi";
  if (/^\/orders\/production(?:[?#]|$)/.test(returnTo)) return "Hàng chờ sản xuất";
  if (/^\/audit(?:[?#]|$)/.test(returnTo)) return "Lịch sử thay đổi";
  if (/^\/payments\/review(?:[?#]|$)/.test(returnTo)) return "Duyệt thanh toán";
  return "Đơn hàng";
}

function withReturnTo(path: string, returnTo: string) {
  if (returnTo === "/orders") return path;
  const params = new URLSearchParams({ returnTo });
  return `${path}?${params}`;
}

export function ProductionOnlyOrderDetailFrame({
  ctx,
  showActions,
}: {
  ctx: ProductionOnlyContext;
  showActions: boolean;
}) {
  const { order, productionDetail, returnTo } = ctx;
  const warehouseReceipts = ctx.warehouseReceipts ?? [];
  const [loaded, setLoaded] = useState<ProductionOnlyContext | null>(showActions ? ctx : null);
  const [source, setSource] = useState(ctx);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<symbol | null>(null);
  const requestExitRef = useRef<(() => void) | null>(null);
  if (source !== ctx) {
    setSource(ctx);
    setLoaded(showActions ? ctx : null);
    setLoading(false);
    setError(false);
  }
  useLayoutEffect(() => () => { request.current = null; }, [ctx, showActions]);
  const detailHref = withReturnTo(`/orders/${order.id}`, returnTo);
  const closeOverlay = () => {
    setLoaded(null);
  };
  const actionsParams = new URLSearchParams({ view: "actions" });
  if (returnTo !== "/orders") actionsParams.set("returnTo", returnTo);
  const actionsHref = `/orders/${order.id}?${actionsParams}`;
  const stageLabel = productionStageLabel[productionDetail.stage];
  const options: { allowed: string[]; task: OrderActionTaskId; label: string }[] = [
    { allowed: ["CREATE_CUT_ORDER"], task: "cut", label: "Lập lệnh cắt" },
    { allowed: ["CONFIRM_SUPPLIER_ORDER"], task: "supplier", label: "Xác nhận đặt NCC" },
    { allowed: ["START_PULLING"], task: "pulling", label: "Xác nhận đang kéo" },
    { allowed: ["UPLOAD_RECEIPT", "CONFIRM_WAREHOUSE_RECEIPT"], task: "stock", label: "Xác nhận nhập kho" },
    { allowed: ["CONFIRM_STOCK_READY"], task: "stock_ready", label: "Xác nhận đã có hàng" },
  ];
  const task = options.find((option) => option.allowed.some((allowed) => productionDetail.allowedActions.includes(allowed as never)));
  async function openTask(taskId: OrderActionTaskId) {
    if (request.current) return;
    const token = Symbol();
    request.current = token;
    setLoading(true); setError(false);
    try {
      const next = await loadProductionOnlyActionContext(order.id, returnTo, taskId);
      if (request.current !== token) return;
      if (!next || next.order.id !== order.id || next.returnTo !== returnTo) { setError(true); return; }
      setLoaded(next);
    } catch {
      if (request.current === token) setError(true);
    } finally {
      if (request.current === token) { request.current = null; setLoading(false); }
    }
  }

  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        {(
          <nav className={styles.crumb} aria-label="Điều hướng đơn hàng">
            <ReturnLink href={returnTo} className={`${styles.plainBtn} ${styles.crumbBack}`} prefetch={false}>
              <ArrowLeft size={16} aria-hidden="true" /> {returnLabel(returnTo)}
            </ReturnLink>
          </nav>
        )}
        <ProductionFeedback key={order.id} orderId={order.id} />
        <header className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.heroTitleRow}>
              <span className={styles.bh}><h1>{order.orderCode}</h1></span>
            </div>
            <p className={styles.heroSub}>
              {stageLabel}{productionDetail.case ? ` · Đợt ${productionDetail.case.cycle}` : ""} · Chi tiết sản xuất giới hạn
            </p>
          </div>
          {productionDetail.allowedActions.length > 0 && (
            <div className={`${styles.quick} ${styles.v9ProductionBar}`} data-bottom-action-bar="">
              <Link href={task ? taskHref(order.id, returnTo, task.task) : actionsHref} className={styles.primaryBtn} prefetch={false} onClick={task ? (event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); void openTask(task.task); } : undefined}>
                {task?.label ?? "Xử lý sản xuất"} <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          )}
        </header>
        {loading && (
          <div className={styles.loadingBarCard} role="status">
            <span>Đang tải thao tác...</span>
            <div className={styles.loadingTrack} aria-hidden="true" />
          </div>
        )}
        {error && <p className={`${styles.flag} ${styles.flagDanger}`} role="alert">Không thể tải thao tác. Vui lòng thử lại.</p>}

        {(
          <section className={styles.card} aria-labelledby="production-only-detail-title">
            <div className={styles.cardTitle}>
              <Package size={20} aria-hidden="true" />
              <h2 id="production-only-detail-title">Thông tin sản xuất được phép xem</h2>
            </div>
            <div className={`${styles.cardInner} ${styles.stack}`}>
              {productionDetail.cutOrderText && (
                <div className={`${styles.field} ${styles.noteBox}`}>
                  <small>Lệnh cắt</small>
                  <strong>{productionDetail.cutOrderText}</strong>
                </div>
              )}
              {productionDetail.requestedSlaText && (
                <div className={styles.field}>
                  <small>Yêu cầu hạn</small>
                  <strong>{productionDetail.requestedSlaText}</strong>
                </div>
              )}
              {productionDetail.supplier && (
                <div className={styles.field}>
                  <small>Nhà cung cấp</small>
                  <strong>{productionDetail.supplier.name}</strong>
                </div>
              )}
              {warehouseReceipts.length > 0 && (
                <WarehouseReceiptPhotosSection receipts={warehouseReceipts} />
              )}
              {productionDetail.allowedActions.length === 0 && (
                <p className={styles.flag}>Chỉ xem tiến độ ở bước này.</p>
              )}
            </div>
          </section>
        )}
      </div>
      {loaded && (
        <OrderActionOverlay
          title={`Xử lý sản xuất · ${order.orderCode}`}
          subtitle={`${stageLabel}${productionDetail.case ? ` · Đợt ${productionDetail.case.cycle}` : ""}`}
          wide={loaded.actionTaskSelection?.kind === "selected" && (loaded.actionTaskSelection.action === "CONFIRM_SUPPLIER_ORDER" || loaded.actionTaskSelection.action === "RECEIPT_AND_CONFIRM")}
          closeHref={detailHref}
          onRequestClose={() => requestExitRef.current ? requestExitRef.current() : closeOverlay()}
        >
        {loaded.actionTaskSelection?.kind !== "unavailable" ? <ProductionOnlyActions
          orderId={loaded.order.id} orderCode={loaded.order.orderCode} orderVersion={loaded.order.version}
          detail={loaded.productionDetail} supplierCatalog={loaded.supplierCatalog} detailHref={detailHref}
          returnHref={loaded.fromDashboard ? loaded.returnTo : detailHref}
          onlyAction={loaded.actionTaskSelection?.action} requestExitRef={requestExitRef}
          onExitToDetail={closeOverlay} onCompleted={closeOverlay}
        /> : <section role="alert"><h2>Thao tác không còn khả dụng</h2><p>Không có biểu mẫu thay thế nào được mở.</p><button type="button" className={styles.secondaryBtn} onClick={closeOverlay}>Đóng</button></section>}
      </OrderActionOverlay>
      )}
    </div>
  );
}
