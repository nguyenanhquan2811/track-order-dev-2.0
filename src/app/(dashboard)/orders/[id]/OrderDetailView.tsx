"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Clock,
  FileText,
  Pencil,
  Truck,
  Users,
  ArrowRight,
} from "lucide-react";
import { OrderDelivery, OrderStatus, PhotoType } from "@prisma/client";
import { ViewImageMulti, type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import {
  ORDER_DELIVERY_LABELS,
  ORDER_TYPE_DETAIL_LABELS,
  PAYMENT_LABELS,
  getOrderDetailSlaIndicator,
} from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { productionStageLabel } from "../production/productionPresentation";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { nextResponsible, nextWork } from "./orderDetailV9";
import { DeliveryEpodProofPanel } from "./DeliveryEpodProofPanel";
import { WarehouseReceiptPhotosSection } from "./WarehouseReceiptPhotosSection";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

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
  const { order, returnTo, tasks, productionDetail } = ctx;
  const sla = getOrderDetailSlaIndicator(order.slaDeadline, order.orderStatus);
  const SlaIcon = sla.icon;

  const editHref = withReturnTo(`/orders/${order.id}/edit`, returnTo);
  const dispatchTask =
    tasks.find((t) => t.id === "dispatch" || t.id === "vehicle") ??
    (order.orderStatus === OrderStatus.DELIVERED ? tasks.find((t) => t.id === "photos") : undefined);
  const dispatchShortcutHref = dispatchTask
    ? withReturnTo(`/orders/${order.id}`, returnTo, { view: "actions", task: dispatchTask.id })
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
  const warehouseReceipts = ctx.warehouseReceipts ?? [];

  const primaryHandoverTask = tasks.find(
    (t) => t.id === "finish" || t.id === "pickup" || t.id === "start",
  );

  const totalAmountStr = order.totalAmount?.toString() ?? null;
  const driverName = order.deliveryPerson?.name?.trim() || null;
  const responsible = nextResponsible({
    status: order.orderStatus,
    productionStage: productionDetail?.stage,
    creator: order.createdBy.name,
    driver: driverName,
  });
  const isAwaitingCreatorCutOrder =
    order.orderStatus === OrderStatus.NO_STOCK || productionDetail?.stage === "AWAITING_CUT_ORDER";
  const isNonCoordinatorProductionStage =
    order.orderStatus === OrderStatus.CUT_ORDER_CREATED ||
    order.orderStatus === OrderStatus.SUPPLIER_ORDERED ||
    order.orderStatus === OrderStatus.PULLING ||
    productionDetail?.stage === "CUT_ORDER_CREATED" ||
    productionDetail?.stage === "SUPPLIER_ORDERED" ||
    productionDetail?.stage === "PULLING";
  const responsiblePerson = isAwaitingCreatorCutOrder
    ? order.createdBy.name
    : !isNonCoordinatorProductionStage &&
        (order.orderStatus === OrderStatus.WAREHOUSE_RECEIVED ||
          order.orderStatus === OrderStatus.STOCK_READY ||
          order.orderStatus === OrderStatus.CREATED ||
          order.orderStatus === OrderStatus.PREPARING ||
          order.orderStatus === OrderStatus.PREPARED ||
          order.orderStatus === OrderStatus.DELIVERING ||
          productionDetail?.stage === "WAREHOUSE_RECEIVED" ||
          productionDetail?.stage === "STOCK_READY")
      ? driverName
      : null;
  const initials = responsiblePerson?.trim().split(/\s+/).slice(-2).map((part) => part[0]).join("").toUpperCase();
  const responsibleRelation = responsiblePerson
    ? isAwaitingCreatorCutOrder
      ? "Người tạo đơn"
      : "Người giao hàng"
    : null;
  const work = order.orderStatus === OrderStatus.PREPARING && !productionDetail && !tasks.some((task) => task.id === "prepare")
    ? null : nextWork(order.orderStatus, productionDetail?.stage);

  return (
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
            {responsible && <div className={`${styles.wide} ${styles.v9Responsible} ${responsiblePerson ? styles.v9ResponsiblePersonal : styles.v9ResponsibleDept}`} role="group" aria-label="Phụ trách bước tiếp theo">
              <span className={styles.v9ResponsibleAvatar} aria-hidden="true">{initials || <Users size={20} />}</span>
              <div className={styles.v9ResponsibleBody}>
                <small>Phụ trách bước tiếp theo</small>
                <strong>{responsible}{responsibleRelation && <small>{responsibleRelation}</small>}</strong>
                {work && <span className={styles.v9ResponsibleTask}><ArrowRight size={16} aria-hidden="true" />{work}</span>}
              </div>
            </div>}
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
            <span className={styles.slaBannerLabel}>
              <Clock size={16} aria-hidden="true" />
              Hạn giao · {formatDateTime(order.slaDeadline)}
            </span>
            <span className={styles.slaBannerStatus} style={{ fontWeight: sla.fontWeight }}>
              <SlaIcon size={15} aria-hidden="true" />
              {sla.text}
            </span>
          </div>

          {/* Tóm tắt sản xuất khi được quyền đọc (F) */}
          {productionDetail && (
            <div className={styles.flag}>
              <strong>
                Lệnh cắt{productionDetail.case ? ` · Đợt ${productionDetail.case.cycle}` : ""} ·{" "}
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

          {warehouseReceipts.length > 0 && (
            <WarehouseReceiptPhotosSection receipts={warehouseReceipts} />
          )}

          <div className={`${styles.field} ${styles.noteBox}`}>
            <small>Ghi chú bán hàng</small>
            <strong>{order.salesNote || "Không có"}</strong>
          </div>

          <p className={styles.metaTimestamp}>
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
            <p className={styles.metaTimestamp}>
              Chưa có ảnh giao hàng.
            </p>
          )}

          {order.orderDelivery === OrderDelivery.DELIVERY && order.orderStatus === OrderStatus.DELIVERED && (
            <DeliveryEpodProofPanel key={order.id} orderId={order.id} />
          )}

          {primaryHandoverTask && (
            <div
              className={`${styles.flag} ${
                primaryHandoverTask.blocked ? styles.flagWarn : styles.flagGood
              }`}
            >
              {primaryHandoverTask.blocked
                ? primaryHandoverTask.blockedReasons.join(" ")
                : "Đủ điều kiện bàn giao."}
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
  );
}
