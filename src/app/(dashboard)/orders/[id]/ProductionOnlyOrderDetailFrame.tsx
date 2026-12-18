import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { productionStageLabel } from "../production/productionPresentation";
import { ProductionFeedback } from "../production/ProductionFeedback";
import { isTaskReturnHref } from "./orderDetailNavigation";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { ProductionOnlyActions } from "./ProductionOnlyActions";
import styles from "./orderDetailUx.module.css";

type ProductionOnlyContext = Extract<OrderDetailContextResult, { found: true; access: "production-only" }>;

function returnLabel(returnTo: string) {
  if (isTaskReturnHref(returnTo)) return "Công việc của tôi";
  if (/^\/orders\/production(?:[?#]|$)/.test(returnTo)) return "Hàng chờ sản xuất";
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
  const detailHref = withReturnTo(`/orders/${order.id}`, returnTo);
  const actionsParams = new URLSearchParams({ view: "actions" });
  if (returnTo !== "/orders") actionsParams.set("returnTo", returnTo);
  const actionsHref = `/orders/${order.id}?${actionsParams}`;
  const stageLabel = productionStageLabel[productionDetail.stage];

  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        {!showActions && (
          <nav className={styles.crumb} aria-label="Điều hướng đơn hàng">
            <Link href={returnTo} className={`${styles.plainBtn} ${styles.crumbBack}`} prefetch={false}>
              <ArrowLeft size={16} aria-hidden="true" /> {returnLabel(returnTo)}
            </Link>
          </nav>
        )}
        {!showActions && <ProductionFeedback key={order.id} orderId={order.id} />}
        <header className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.heroTitleRow}>
              <span className={styles.bh}><h1>{order.orderCode}</h1></span>
            </div>
            <p className={styles.heroSub}>
              {stageLabel}{productionDetail.case ? ` · Lượt ${productionDetail.case.cycle}` : ""} · Chi tiết sản xuất giới hạn
            </p>
          </div>
          {!showActions && productionDetail.allowedActions.length > 0 && (
            <div className={styles.quick}>
              <Link href={actionsHref} className={styles.primaryBtn} prefetch={false}>
                Xử lý sản xuất <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          )}
        </header>

        {showActions && ctx.actionTaskSelection?.kind === "unavailable" ? (
          <section className={styles.card} role="alert">
            <div className={styles.cardTitle}>
              <h2>Thao tác không còn khả dụng</h2>
            </div>
            <div className={`${styles.cardInner} ${styles.stack}`}>
              <p className={styles.flag}>Công việc được yêu cầu không còn hợp lệ cho lượt sản xuất hiện tại. Không có biểu mẫu thay thế nào được mở.</p>
              <div>
                <Link href={returnTo} className={styles.primaryBtn} prefetch={false}>
                  <ArrowLeft size={16} aria-hidden="true" /> {returnLabel(returnTo)}
                </Link>
              </div>
            </div>
          </section>
        ) : showActions ? (
          <ProductionOnlyActions
            orderId={order.id}
            orderCode={order.orderCode}
            orderVersion={order.version}
            detail={productionDetail}
            supplierCatalog={ctx.supplierCatalog}
            detailHref={detailHref}
            returnHref={ctx.fromDashboard ? returnTo : detailHref}
            onlyAction={ctx.actionTaskSelection?.kind === "selected" ? ctx.actionTaskSelection.action : undefined}
          />
        ) : (
          <section className={styles.card} aria-labelledby="production-only-detail-title">
            <div className={styles.cardTitle}>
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
              {productionDetail.allowedActions.length === 0 && (
                <p className={styles.flag}>Tài khoản của bạn chỉ có thể xem tiến độ sản xuất ở bước này.</p>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
