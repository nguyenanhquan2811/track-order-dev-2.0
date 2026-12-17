"use client";

import Link from "next/link";
import { ProductionFeedback } from "../production/ProductionFeedback";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  FileText,
  Link2,
  Pencil,
  Truck,
} from "lucide-react";
import { OrderDelivery, OrderStatus, PhotoType } from "@prisma/client";
import { CopyButton } from "@/shared/components/CopyButton";
import GenerateTrackingLinkButton from "@/modules/tracking/client/GenerateTrackingLinkButton";
import { ViewImageMulti, type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import {
  ORDER_DELIVERY_LABELS,
  ORDER_TYPE_DETAIL_LABELS,
  PAYMENT_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  STATUS_TEXT_COLORS,
  getOrderDetailSlaIndicator,
} from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { productionStageLabel } from "../production/productionPresentation";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { OrderHistoryDrawer } from "./OrderHistoryDrawer";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true }>;

function formatMoney(amount: string | null): string {
  if (amount === null) return "Chưa đặt";
  return `${new Intl.NumberFormat("vi-VN").format(Number(amount))} ₫`;
}

function withReturnTo(path: string, returnTo: string, extra?: Record<string, string>) {
  const params = new URLSearchParams();
  if (returnTo && returnTo !== "/orders") {
    params.set("returnTo", returnTo);
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      params.set(k, v);
    }
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function OrderDetailView({ ctx }: { ctx: FoundContext }) {
  const router = useRouter();
  const { order, returnTo, tasks, productionDetail, productionPresentation } = ctx;
  const statusLabel = productionPresentation.statusLabel ?? STATUS_LABELS[order.orderStatus];
  const sla = getOrderDetailSlaIndicator(order.slaDeadline, order.orderStatus);
  const SlaIcon = sla.icon;

  const hasActions = tasks.length > 0;
  const editHref = withReturnTo(`/orders/${order.id}/edit`, returnTo);
  const actionsHref = withReturnTo(`/orders/${order.id}/actions`, returnTo);
  const dispatchTask = tasks.find((t) => t.id === "dispatch" || t.id === "vehicle");
  const dispatchShortcutHref = dispatchTask
    ? withReturnTo(`/orders/${order.id}/actions`, returnTo, { task: dispatchTask.id })
    : null;

  const isDriverPriorityMobile =
    ctx.isAssignedDriver &&
    (order.orderStatus === OrderStatus.PREPARED || order.orderStatus === OrderStatus.DELIVERING);

  const deliveryPhotos: OrderPhotoView[] = [
    ...ctx.photosByType[PhotoType.BEFORE_DELIVERY],
    ...ctx.photosByType[PhotoType.AFTER_DELIVERY],
    ...ctx.photosByType[PhotoType.RECEIPT],
  ];
  const paymentPhotos = ctx.photosByType[PhotoType.CONFIRM_RECEIPT_PAYMENT];

  const primaryHandoverTask = tasks.find(
    (t) => t.id === "finish" || t.id === "pickup" || t.id === "start",
  );

  const heroSubtitle = productionDetail?.case
    ? `${order.customerName} · Sản xuất: ${productionStageLabel[productionDetail.stage]}`
    : `${order.customerName} · Hạn ${formatDateTime(order.slaDeadline)}`;

  const totalAmountStr = order.totalAmount?.toString() ?? null;

  return (
    <div className={styles.shell}>
      <div className={styles.wrap}>
        {/* Hàng điều hướng đầu: Quay lại + Lịch sử */}
        <nav className={styles.crumb} aria-label="Điều hướng đơn hàng">
          <Link href={returnTo} className={`${styles.plainBtn} ${styles.crumbBack}`} prefetch={false}>
            <ArrowLeft size={16} />
            <span>{/^\/orders\/production(?:[?#]|$)/.test(returnTo) ? "Hàng chờ sản xuất" : "Đơn hàng"}</span>
          </Link>
          <OrderHistoryDrawer
            orderCode={order.orderCode}
            createdAt={order.createdAt}
            statusLogs={order.statusLogs}
            statusLabels={productionPresentation.logLabels}
            productionEvents={ctx.productionHistory ?? ctx.productionEvents}
          />
        </nav>
        <ProductionFeedback key={order.id} orderId={order.id} />

        {/* Hero */}
        <header className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.heroTitleRow}>
              <span className={styles.bh}>
                <h1>{order.orderCode}</h1>
              </span>
              <span
                className={styles.pill}
                style={{
                  backgroundColor: STATUS_COLORS[order.orderStatus],
                  color: STATUS_TEXT_COLORS[order.orderStatus],
                }}
              >
                {statusLabel}
              </span>
            </div>
            <p className={styles.heroSub}>{heroSubtitle}</p>
          </div>

          <div className={styles.quick}>
            <CopyButton
              text={order.orderCode}
              label="Copy mã đơn"
              copiedLabel="Đã copy mã"
              title={`Sao chép mã ${order.orderCode}`}
              ariaLabel={`Sao chép mã ${order.orderCode}`}
              className={styles.secondaryBtn}
            />
            {ctx.canManageTracking && (
              <GenerateTrackingLinkButton
                orderCode={order.orderCode}
                className={styles.secondaryBtn}
              />
            )}
            {hasActions && (
              <Link
                href={actionsHref}
                className={`${styles.primaryBtn} ${styles.desktopOnly}`}
                prefetch={false}
              >
                <span>Xử lý đơn</span>
                <ArrowRight size={17} />
              </Link>
            )}
          </div>
        </header>

        {/* Hai thẻ chính thường trực: Chi tiết + Giao hàng */}
        <div className={`${styles.grid} ${isDriverPriorityMobile ? styles.driverPriority : ""}`}>
          {/* Thẻ 1: Chi tiết đơn hàng */}
          <section className={styles.card} aria-labelledby="order-detail-basic-title">
            <div className={styles.cardTitle}>
              <FileText size={20} />
              <h2 id="order-detail-basic-title">Chi tiết đơn hàng</h2>
              {ctx.canEditBasic && (
                <Link
                  href={editHref}
                  className={`${styles.plainBtn} ${styles.cardTitleAction}`}
                  aria-label="Sửa chi tiết đơn hàng"
                  prefetch={false}
                >
                  <Pencil size={15} />
                  <span>Sửa</span>
                </Link>
              )}
            </div>
            <div className={`${styles.cardInner} ${styles.stack}`}>
              <div className={styles.pair}>
                <div className={`${styles.field} ${styles.wide} ${styles.fieldBig}`}>
                  <small>Khách hàng</small>
                  <strong>{order.customerName}</strong>
                </div>
                <div className={styles.field}>
                  <small>Loại đơn</small>
                  <strong>{ORDER_TYPE_DETAIL_LABELS[order.orderType]}</strong>
                </div>
                <div className={styles.field}>
                  <small>Nhận hàng</small>
                  <strong>{ORDER_DELIVERY_LABELS[order.orderDelivery]}</strong>
                </div>
                <div className={`${styles.field} ${styles.fieldBig}`}>
                  <small>Tổng tiền</small>
                  <strong>{formatMoney(totalAmountStr)}</strong>
                </div>
                <div className={styles.field}>
                  <small>Thanh toán</small>
                  <strong>{PAYMENT_LABELS[order.paymentStatus]}</strong>
                </div>
              </div>

              {/* SLA Banner (X8) */}
              <div className={styles.slaBanner} data-variant={sla.variant}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
                  <Clock size={16} />
                  Hạn giao · {formatDateTime(order.slaDeadline)}
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: sla.fontWeight }}>
                  <SlaIcon size={15} />
                  {sla.text}
                </span>
              </div>

              {/* Tóm tắt sản xuất khi được quyền đọc (F) */}
              {productionDetail && (
                <div className={styles.flag}>
                  <strong>
                    Sản xuất{productionDetail.case ? ` · Lượt ${productionDetail.case.cycle}` : ""} ·{" "}
                    {productionStageLabel[productionDetail.stage]}
                  </strong>
                  {productionDetail.cutOrderText && (
                    <p>Lệnh cắt: {productionDetail.cutOrderText}</p>
                  )}
                  {productionDetail.requestedSlaText && (
                    <p>Yêu cầu hạn (không thay SLA gốc): {productionDetail.requestedSlaText}</p>
                  )}
                  {productionDetail.supplier && (
                    <p>NCC: {productionDetail.supplier.name}</p>
                  )}
                </div>
              )}

              <div className={`${styles.field} ${styles.noteBox}`}>
                <small>Ghi chú bán hàng</small>
                <strong>{order.salesNote || "Không có"}</strong>
              </div>

              <p className={styles.heroSub} style={{ marginTop: 0 }}>
                Tạo lúc {formatDateTime(order.createdAt)} bởi {order.createdBy.name}
              </p>
            </div>
          </section>

          {/* Thẻ 2: Giao hàng & Ảnh */}
          <section
            className={`${styles.card} ${styles.deliveryCard}`}
            aria-labelledby="order-detail-delivery-title"
          >
            <div className={styles.cardTitle}>
              <Truck size={20} />
              <h2 id="order-detail-delivery-title">Giao hàng</h2>
              {dispatchShortcutHref && (
                <Link
                  href={dispatchShortcutHref}
                  className={`${styles.plainBtn} ${styles.cardTitleAction}`}
                  prefetch={false}
                >
                  <Pencil size={15} />
                  <span>Sửa</span>
                </Link>
              )}
            </div>
            <div className={`${styles.cardInner} ${styles.stack}`}>
              <div className={styles.pair}>
                <div className={`${styles.field} ${styles.wide} ${styles.fieldBig}`}>
                  <small>
                    {order.orderDelivery === OrderDelivery.SELF_PICKUP
                      ? "Điểm lấy hàng"
                      : "Địa chỉ giao hàng"}
                  </small>
                  <strong>
                    {order.deliveryAddress ||
                      (order.orderDelivery === OrderDelivery.SELF_PICKUP
                        ? "Khách tự đến lấy"
                        : "Chưa gán địa chỉ")}
                  </strong>
                </div>
                <div className={styles.field}>
                  <small>Người phụ trách</small>
                  <strong>
                    {order.deliveryPerson
                      ? `${order.deliveryPerson.name} (${order.deliveryPerson.phone_number})`
                      : "Chưa gán"}
                  </strong>
                </div>
                <div className={styles.field}>
                  <small>Xe giao</small>
                  <strong>
                    {order.vehicleInfo ||
                      (order.orderDelivery === OrderDelivery.SELF_PICKUP
                        ? "Không yêu cầu"
                        : "Chưa chọn")}
                  </strong>
                </div>
              </div>

              <div className={`${styles.field} ${styles.noteBox}`}>
                <small>Ghi chú điều phối</small>
                <strong>{order.dispatchNote || "Không có"}</strong>
              </div>

              <div className={`${styles.sectionLine} ${styles.rule}`}>
                <h3>Ảnh giao hàng</h3>
                <small>
                  Trước: {ctx.photosByType[PhotoType.BEFORE_DELIVERY].length} · Sau:{" "}
                  {ctx.photosByType[PhotoType.AFTER_DELIVERY].length}
                  {order.orderDelivery !== OrderDelivery.SELF_PICKUP
                    ? ` · Phiếu: ${ctx.photosByType[PhotoType.RECEIPT].length}`
                    : ""}
                </small>
              </div>

              {deliveryPhotos.length > 0 ? (
                <div className={styles.proofBox}>
                  <ViewImageMulti
                    filePaths={deliveryPhotos.map((p) => p.filePath)}
                    thumbnailPaths={deliveryPhotos.map((p) => p.thumbnailPath)}
                    photoIds={deliveryPhotos.map((p) => p.id)}
                    deletePermissions={deliveryPhotos.map((p) => p.canDelete ?? false)}
                    onDeleted={() => router.refresh()}
                  />
                </div>
              ) : (
                <p className={styles.heroSub} style={{ marginTop: 0 }}>
                  Chưa có ảnh giao hàng.
                </p>
              )}

              {primaryHandoverTask && (
                <div
                  className={`${styles.flag} ${
                    primaryHandoverTask.blocked ? styles.flagWarn : styles.flagGood
                  }`}
                >
                  {primaryHandoverTask.blocked
                    ? primaryHandoverTask.blockedReasons.join(" ")
                    : "Đã đủ điều kiện và ảnh cho bước bàn giao hiện tại."}
                </div>
              )}

              {paymentPhotos.length > 0 && (
                <>
                  <div className={`${styles.sectionLine} ${styles.rule}`}>
                    <h3>Ảnh thanh toán nhân viên</h3>
                    <small>{paymentPhotos.length} ảnh</small>
                  </div>
                  <div className={styles.proofBox}>
                    <ViewImageMulti
                      filePaths={paymentPhotos.map((p) => p.filePath)}
                      thumbnailPaths={paymentPhotos.map((p) => p.thumbnailPath)}
                      photoIds={paymentPhotos.map((p) => p.id)}
                      deletePermissions={paymentPhotos.map((p) => p.canDelete ?? false)}
                      onDeleted={() => router.refresh()}
                    />
                  </div>
                </>
              )}
            </div>
          </section>
        </div>

        {!hasActions && <div className={styles.bottomClearance} />}
      </div>

      {/* Thanh đáy sticky mobile chỉ hiện khi có việc */}
      {hasActions && (
        <footer className={`${styles.foot} ${styles.mobileOnly}`}>
          <div className={styles.footRow} style={{ width: "100%" }}>
            <Link href={actionsHref} className={styles.primaryBtn} style={{ width: "100%" }} prefetch={false}>
              <Link2 size={17} style={{ display: "none" }} />
              <span>Xử lý đơn</span>
              <ArrowRight size={17} />
            </Link>
          </div>
        </footer>
      )}
    </div>
  );
}
