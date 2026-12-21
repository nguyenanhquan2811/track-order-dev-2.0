import { ArrowLeft, Pencil } from "lucide-react";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import NotFound from "@/shared/components/404Page";
import OrderBasicInforEdit from "@/shared/components/order/OrderBasicInforEdit";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import OrderDetailRealtimeRefresh from "../OrderDetailRealtimeRefresh";
import { loadOrderDetailContext } from "../orderDetailContext.server";
import styles from "../orderDetailUx.module.css";

export default async function OrderEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const ctx = await loadOrderDetailContext(id, resolvedSearchParams);

  if (!ctx.found || ctx.access !== "full") {
    return <NotFound href={ctx.returnTo} />;
  }

  const detailHref =
    ctx.returnTo !== "/orders"
      ? `/orders/${ctx.order.id}?returnTo=${encodeURIComponent(ctx.returnTo)}`
      : `/orders/${ctx.order.id}`;

  if (!ctx.canEditBasic) {
    return <NotFound href={detailHref} />;
  }

  const { order, productionPresentation } = ctx;
  const statusLabel = productionPresentation.statusLabel ?? STATUS_LABELS[order.orderStatus];

  return (
    <div className={styles.shell}>
      <OrderDetailRealtimeRefresh orderId={order.id} version={order.version} />
      <main className={styles.editorWrap}>
        <nav className={styles.crumb} aria-label="Điều hướng chỉnh sửa đơn">
          <ReturnLink href={detailHref} className={`${styles.plainBtn} ${styles.crumbBack}`} prefetch={false}>
            <ArrowLeft size={16} />
            <span>Chi tiết đơn</span>
          </ReturnLink>
          <span
            className={styles.pill}
            style={{
              backgroundColor: STATUS_COLORS[order.orderStatus],
              color: STATUS_TEXT_COLORS[order.orderStatus],
            }}
          >
            {statusLabel}
          </span>
        </nav>

        <section className={styles.card} aria-labelledby="edit-order-page-title">
          <div className={styles.cardTitle}>
            <Pencil size={19} />
            <h1 id="edit-order-page-title" style={{ margin: 0, fontSize: 19, letterSpacing: "-0.02em" }}>
              Chỉnh sửa chi tiết đơn hàng
            </h1>
          </div>
          <div className={styles.cardInner}>
            <OrderBasicInforEdit
              key={order.id}
              mode="page"
              orderId={order.id}
              version={order.version}
              orderCode={order.orderCode}
              customerName={order.customerName}
              orderType={order.orderType}
              orderDelivery={order.orderDelivery}
              salesNote={order.salesNote ?? null}
              totalAmount={order.totalAmount?.toString() ?? null}
              paymentStatus={order.paymentStatus}
              orderStatus={order.orderStatus}
              returnTo={ctx.returnTo}
            />
          </div>
        </section>
      </main>
    </div>
  );
}
