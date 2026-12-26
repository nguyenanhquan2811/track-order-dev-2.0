"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Pencil,
  Scissors,
  Truck,
  Users,
  ArrowRight,
} from "lucide-react";
import { OrderDelivery, OrderStatus, PhotoType } from "@prisma/client";
import { CopyButton } from "@/shared/components/CopyButton";
import { ViewImageMulti, type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import {
  ORDER_DELIVERY_LABELS,
  ORDER_TYPE_DETAIL_LABELS,
  PAYMENT_LABELS,
  getOrderDetailSlaIndicator,
} from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import type { ProductionStage, ProductionTrack } from "@/modules/orders/domain/productionStateMachine";
import { productionStageLabel, productionTrackLabel } from "@/modules/orders/productionStageLabels";
import type { OrderDetailContextResult } from "./orderDetailContext.server";
import { nextResponsible, nextWork } from "./orderDetailV9";
import { DeliveryEpodProofPanel } from "./DeliveryEpodProofPanel";
import { OrderComplaintsSection } from "./complaints/OrderComplaintsSection";
import { COMPLAINT_RESOLUTION_SHORT_LABELS } from "@/modules/complaints/domain/labels";
import complaintStyles from "./complaints/complaints.module.css";
import styles from "./orderDetailUx.module.css";

type FoundContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

function formatMoney(amount: string | null): string {
  if (amount === null) return "Chưa đặt";
  return `${new Intl.NumberFormat("vi-VN").format(Number(amount))} ₫`;
}

function formatMilestone(log: { createdAt: Date; changedBy: { name: string } | null }): string {
  const time = formatDateTime(log.createdAt);
  const actorName = log.changedBy?.name?.trim();
  return actorName ? `${time} · ${actorName}` : time;
}

function getCutOrderStatusBadge(stage: ProductionStage, isClosed: boolean): {
  label: string;
  tone: "default" | "done" | "closed" | "waiting";
} {
  if (isClosed) {
    return stage === "STOCK_READY"
      ? { label: "Đã hoàn tất", tone: "done" }
      : { label: "Đã đóng", tone: "closed" };
  }
  if (stage === "STOCK_READY") return { label: productionStageLabel[stage], tone: "done" };
  if (stage === "AWAITING_CUT_ORDER") return { label: productionStageLabel[stage], tone: "waiting" };
  return { label: productionStageLabel[stage], tone: "default" };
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
  const [cutOrderOpen, setCutOrderOpen] = useState(false);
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
  const warehouseReceiptPhotos = ctx.photosByType[PhotoType.WAREHOUSE_RECEIPT];

  const primaryHandoverTask = tasks.find(
    (t) => t.id === "finish" || t.id === "pickup" || t.id === "start",
  );

  const totalAmountStr = order.totalAmount?.toString() ?? null;
  const driverName = order.deliveryPerson?.name?.trim() || null;
  const nextTrack = productionDetail?.nextTrack ?? order.activeProductionNextTrack ?? null;
  const responsible = nextResponsible({
    status: order.orderStatus,
    productionStage: productionDetail?.stage,
    nextTrack,
    creator: order.createdBy.name,
    driver: driverName,
  });
  const isAwaitingCreatorCutOrder =
    order.orderStatus === OrderStatus.NO_STOCK || productionDetail?.stage === "AWAITING_CUT_ORDER";
  const isProcurementOrWarehouseStage =
    order.orderStatus === OrderStatus.PULLING ||
    productionDetail?.stage === "PULLING" ||
    ((order.orderStatus === OrderStatus.CUT_ORDER_CREATED || productionDetail?.stage === "CUT_ORDER_CREATED") &&
      nextTrack === "PULLING");
  const isCoordinatorProductionStage =
    order.orderStatus === OrderStatus.CUTTING ||
    productionDetail?.stage === "CUTTING" ||
    ((order.orderStatus === OrderStatus.CUT_ORDER_CREATED || productionDetail?.stage === "CUT_ORDER_CREATED") &&
      nextTrack === "CUTTING");
  const responsiblePerson = isAwaitingCreatorCutOrder
    ? order.createdBy.name
    : !isProcurementOrWarehouseStage &&
        !isCoordinatorProductionStage &&
        (order.orderStatus === OrderStatus.STOCK_READY ||
          order.orderStatus === OrderStatus.CREATED ||
          order.orderStatus === OrderStatus.PREPARING ||
          order.orderStatus === OrderStatus.PREPARED ||
          order.orderStatus === OrderStatus.DELIVERING ||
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
    ? null
    : nextWork(order.orderStatus, productionDetail?.stage, nextTrack);

  const latestCase = order.latestProductionCase ?? null;
  const cutOrderInfo =
    latestCase || productionDetail
      ? {
          stage: (productionDetail?.stage ?? latestCase!.stage) as ProductionStage,
          nextTrack: (productionDetail?.nextTrack ?? latestCase?.nextTrack ?? null) as ProductionTrack | null,
          cycle: productionDetail?.case?.cycle ?? latestCase?.cycle ?? 1,
          cutOrderText: productionDetail?.cutOrderText ?? latestCase?.cutOrderText ?? null,
          requestedSlaText: productionDetail?.requestedSlaText ?? latestCase?.requestedSlaText ?? null,
          supplierName: latestCase
            ? (latestCase.supplier?.name ?? null)
            : (productionDetail?.supplier?.name ?? null),
          createdAt: latestCase?.createdAt ?? null,
          closedAt: productionDetail ? null : (latestCase?.closedAt ?? null),
          isClosed: productionDetail ? false : Boolean(latestCase?.closedAt),
        }
      : null;

  const statusLogs = order.statusLogs ?? [];
  const cycleStartMs = cutOrderInfo?.createdAt ? new Date(cutOrderInfo.createdAt).getTime() : null;
  const cycleEndMs = cutOrderInfo?.closedAt ? new Date(cutOrderInfo.closedAt).getTime() : null;
  const cycleLogs = cycleStartMs !== null
    ? statusLogs.filter((log) => {
        const ts = new Date(log.createdAt).getTime();
        return ts >= cycleStartMs && (cycleEndMs === null || ts <= cycleEndMs);
      })
    : [];
  const latestLogMatching = (predicate: (log: (typeof statusLogs)[number]) => boolean) =>
    cycleLogs.find(predicate) ?? null;

  const noStockLog = latestLogMatching(
    (log) => log.fromStatus === OrderStatus.CREATED && log.toStatus === OrderStatus.NO_STOCK,
  );
  const cutCreatedLog = latestLogMatching(
    (log) =>
      log.toStatus === OrderStatus.CUT_ORDER_CREATED &&
      (log.fromStatus === null || log.fromStatus === OrderStatus.NO_STOCK),
  );
  const trackStartedLog =
    cutOrderInfo?.nextTrack === "CUTTING"
      ? latestLogMatching((log) => log.toStatus === OrderStatus.CUTTING && log.fromStatus !== OrderStatus.CUTTING)
      : cutOrderInfo?.nextTrack === "PULLING"
        ? latestLogMatching((log) => log.toStatus === OrderStatus.PULLING && log.fromStatus !== OrderStatus.PULLING)
        : null;
  const stockReadyLog = latestLogMatching(
    (log) =>
      log.toStatus === OrderStatus.STOCK_READY &&
      (log.fromStatus === OrderStatus.CUTTING || log.fromStatus === OrderStatus.PULLING),
  );

  const cutOrderMetaItems = cutOrderInfo
    ? [
        cutOrderInfo.nextTrack
          ? { label: "Hướng xử lý", value: productionTrackLabel[cutOrderInfo.nextTrack] }
          : null,
        cutOrderInfo.supplierName
          ? { label: "Nhà cung cấp", value: cutOrderInfo.supplierName }
          : null,
        cutOrderInfo.cycle > 1
          ? { label: "Lần xử lý", value: `Đợt ${cutOrderInfo.cycle}` }
          : null,
        noStockLog
          ? { label: "Báo thiếu hàng", value: formatMilestone(noStockLog) }
          : null,
        cutCreatedLog
          ? { label: "Lập lệnh cắt", value: formatMilestone(cutCreatedLog) }
          : null,
        trackStartedLog && cutOrderInfo.nextTrack
          ? {
              label: cutOrderInfo.nextTrack === "CUTTING" ? "Bắt đầu cắt" : "Chuyển đang kéo",
              value: formatMilestone(trackStartedLog),
            }
          : null,
        stockReadyLog
          ? { label: "Đã có hàng", value: formatMilestone(stockReadyLog) }
          : null,
        cutOrderInfo.isClosed && !stockReadyLog && cutOrderInfo.closedAt
          ? { label: "Đóng nhánh lúc", value: formatDateTime(cutOrderInfo.closedAt) }
          : null,
      ].filter((item): item is { label: string; value: string } => item !== null)
    : [];

  const cutOrderBadge = cutOrderInfo
    ? getCutOrderStatusBadge(cutOrderInfo.stage, cutOrderInfo.isClosed)
    : null;
  const CutOrderIcon = cutOrderInfo?.nextTrack === "PULLING" ? Truck : Scissors;
  const cutOrderBadgeToneClass =
    cutOrderBadge?.tone === "done"
      ? styles.cutOrderStatusDone
      : cutOrderBadge?.tone === "closed"
        ? styles.cutOrderStatusClosed
        : cutOrderBadge?.tone === "waiting"
          ? styles.cutOrderStatusWaiting
          : "";

  return (
    <div className={`${styles.grid} ${isDriverPriorityMobile ? styles.driverPriority : ""}`}>
      {/* Banner riêng cho đơn con bù/đổi (KN) */}
      {order.parentOrderId != null && order.orderStatus === OrderStatus.CANCELLED && order.sourceComplaint && (
        <div className={complaintStyles.cancelBanner} style={{ gridColumn: "1 / -1" }} role="alert">
          <strong>
            Đơn {order.orderCode} đã bị huỷ theo phiếu khiếu nại {order.sourceComplaint.code}
          </strong>
          <p>Lý do huỷ: {order.sourceComplaint.cancellationReason || "Không có ghi chú lý do."}</p>
          <small>
            {order.sourceComplaint.cancelledBy ? `Thực hiện bởi ${order.sourceComplaint.cancelledBy.name}` : "Đã huỷ"}
            {order.sourceComplaint.cancelledAt ? ` · ${formatDateTime(order.sourceComplaint.cancelledAt)}` : ""}
          </small>
          <div style={{ marginTop: 4 }}>
            <Link
              href={`/orders/${order.parentOrderId}/complaints/${order.sourceComplaint.id}`}
              className={complaintStyles.btnSecondary}
              prefetch={false}
            >
              Mở phiếu {order.sourceComplaint.code}
            </Link>
          </div>
        </div>
      )}

      {order.parentOrderId != null && order.sourceComplaint && (
        <section className={complaintStyles.card} style={{ gridColumn: "1 / -1" }} aria-label="Thông tin đơn bù/đổi (KN)">
          <div className={complaintStyles.cardHeader}>
            <div className={complaintStyles.btnRow}>
              <span className={complaintStyles.knTag}>
                {order.sourceComplaint.resolution
                  ? COMPLAINT_RESOLUTION_SHORT_LABELS[order.sourceComplaint.resolution]
                  : "KN"} · {order.sourceComplaint.code}
              </span>
              <strong>Đơn giao bù/đổi từ đơn gốc {order.parentOrder?.orderCode ?? `#${order.parentOrderId}`}</strong>
            </div>
            <div className={complaintStyles.btnRow}>
              <Link href={`/orders/${order.parentOrderId}`} className={complaintStyles.btnSecondary} prefetch={false}>
                Xem đơn gốc
              </Link>
              <Link
                href={`/orders/${order.parentOrderId}/complaints/${order.sourceComplaint.id}`}
                className={complaintStyles.btnSecondary}
                prefetch={false}
              >
                Mở phiếu {order.sourceComplaint.code}
              </Link>
            </div>
          </div>
          <div className={complaintStyles.cardBody}>
            <div className={complaintStyles.noteBox}>{order.sourceComplaint.note}</div>
            {order.sourceComplaint.resolutionNote && (
              <small className={complaintStyles.muted}>Kết luận Kho: {order.sourceComplaint.resolutionNote}</small>
            )}
            {order.sourceComplaint.photos.length > 0 && (
              <div className={complaintStyles.photoGrid}>
                {order.sourceComplaint.photos.map((photo) => (
                  <div key={photo.id} className={complaintStyles.photoCard}>
                    <a href={photo.filePath} target="_blank" rel="noreferrer">
                      <img src={photo.thumbnailPath ?? photo.filePath} alt="Ảnh khiếu nại" />
                    </a>
                  </div>
                ))}
              </div>
            )}
            <small className={complaintStyles.muted}>
              Đơn bù/đổi không thu tiền và không huỷ/mở lại trực tiếp tại đây — cần huỷ vui lòng thao tác từ phiếu {order.sourceComplaint.code}.
            </small>
          </div>
        </section>
      )}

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
              <p className={`${styles.metaTimestamp} ${styles.customerCreatedMeta}`}>
                Tạo lúc {formatDateTime(order.createdAt)} bởi {order.createdBy.name}
              </p>
            </div>
            {responsible && (
              <div
                className={`${styles.wide} ${styles.v9Responsible} ${responsiblePerson ? styles.v9ResponsiblePersonal : styles.v9ResponsibleDept}`}
                role="group"
                aria-label="Phụ trách bước tiếp theo"
              >
                <span className={styles.v9ResponsibleAvatar} aria-hidden="true">{initials || <Users size={20} />}</span>
                <div className={styles.v9ResponsibleBody}>
                  <small>Phụ trách bước tiếp theo</small>
                  <strong>{responsible}{responsibleRelation && <small>{responsibleRelation}</small>}</strong>
                  {work && <span className={styles.v9ResponsibleTask}><ArrowRight size={16} aria-hidden="true" />{work}</span>}
                </div>
              </div>
            )}
            <div className={styles.field}>
              <small>Loại đơn</small>
              <strong>{ORDER_TYPE_DETAIL_LABELS[order.orderType]}</strong>
            </div>
            <div className={styles.field}>
              <small>Nhận hàng</small>
              <strong>{ORDER_DELIVERY_LABELS[order.orderDelivery]}</strong>
            </div>
            {order.parentOrderId == null && (
              <>
                <div className={`${styles.field} ${styles.fieldBig}`}>
                  <small>Tổng tiền</small>
                  <strong>{formatMoney(totalAmountStr)}</strong>
                </div>
                <div className={styles.field}>
                  <small>Thanh toán</small>
                  <strong>{PAYMENT_LABELS[order.paymentStatus]}</strong>
                </div>
              </>
            )}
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

          {/* Thông tin lệnh cắt (đang xử lý hoặc đã đi qua nhánh lệnh cắt) */}
          {cutOrderInfo && cutOrderBadge && (
            <div className={styles.cutOrderSection} role="region" aria-label="Thông tin lệnh cắt">
              <button
                type="button"
                className={styles.cutOrderToggle}
                aria-expanded={cutOrderOpen}
                aria-controls={`cut-order-body-${order.id}`}
                onClick={() => setCutOrderOpen((open) => !open)}
              >
                <span className={styles.cutOrderHeaderLeft}>
                  <strong className={styles.cutOrderTitleGroup}>
                    <CutOrderIcon size={16} aria-hidden="true" />
                    <span>Thông tin lệnh cắt</span>
                  </strong>
                  <span className={`${styles.cutOrderStatusBadge} ${cutOrderBadgeToneClass}`}>
                    {cutOrderBadge.label}
                  </span>
                </span>
                <span className={styles.cutOrderToggleIcon} aria-hidden="true">
                  {cutOrderOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </span>
              </button>

              {cutOrderOpen && (
                <div id={`cut-order-body-${order.id}`} className={styles.cutOrderBody}>
                  {cutOrderInfo.cutOrderText ? (
                    <div className={styles.cutOrderContentBox}>
                      <div className={styles.cutOrderLabelRow}>
                        <span className={styles.cutOrderLabel}>Nội dung lệnh cắt</span>
                        <CopyButton
                          text={cutOrderInfo.cutOrderText}
                          title="Sao chép nội dung lệnh cắt"
                          ariaLabel="Sao chép nội dung lệnh cắt"
                          className={styles.cutOrderCopyBtn}
                        />
                      </div>
                      <p className={styles.cutOrderText}>{cutOrderInfo.cutOrderText}</p>
                    </div>
                  ) : cutOrderInfo.stage === "AWAITING_CUT_ORDER" ? (
                    <p className={styles.cutOrderEmptyHint}>Chưa lập lệnh cắt.</p>
                  ) : null}

                  {cutOrderInfo.requestedSlaText && (
                    <div className={styles.cutOrderContentBox}>
                      <div className={styles.cutOrderLabelRow}>
                        <span className={styles.cutOrderLabel}>Yêu cầu hạn SLA</span>
                        <span className={styles.cutOrderLabelHint}>Không thay hạn giao gốc</span>
                      </div>
                      <p className={styles.cutOrderText}>{cutOrderInfo.requestedSlaText}</p>
                    </div>
                  )}

                  {cutOrderMetaItems.length > 0 && (
                    <div className={styles.cutOrderMetaGrid}>
                      {cutOrderMetaItems.map((item) => (
                        <div key={item.label} className={styles.cutOrderMetaItem}>
                          <small>{item.label}</small>
                          <strong>{item.value}</strong>
                        </div>
                      ))}
                    </div>
                  )}

                  {warehouseReceiptPhotos.length > 0 && (
                    <div className={styles.cutOrderPhotosBlock}>
                      <div className={styles.sectionLine}>
                        <h3>Ảnh nhập kho</h3>
                        <small>{warehouseReceiptPhotos.length} ảnh</small>
                      </div>
                      <div className={styles.proofBox}>
                        <ViewImageMulti
                          filePaths={warehouseReceiptPhotos.map((p) => p.filePath)}
                          thumbnailPaths={warehouseReceiptPhotos.map((p) => p.thumbnailPath)}
                          photoIds={warehouseReceiptPhotos.map((p) => p.id)}
                          deletePermissions={warehouseReceiptPhotos.map((p) => p.canDelete ?? false)}
                          onDeleted={() => router.refresh()}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {!cutOrderInfo && warehouseReceiptPhotos.length > 0 && (
            <>
              <div className={`${styles.sectionLine} ${styles.rule}`}>
                <h3>Ảnh nhập kho</h3>
                <small>{warehouseReceiptPhotos.length} ảnh</small>
              </div>
              <div className={styles.proofBox}>
                <ViewImageMulti
                  filePaths={warehouseReceiptPhotos.map((p) => p.filePath)}
                  thumbnailPaths={warehouseReceiptPhotos.map((p) => p.thumbnailPath)}
                  photoIds={warehouseReceiptPhotos.map((p) => p.id)}
                  deletePermissions={warehouseReceiptPhotos.map((p) => p.canDelete ?? false)}
                  onDeleted={() => router.refresh()}
                />
              </div>
            </>
          )}

          <div className={`${styles.field} ${styles.noteBox}`}>
            <small>Ghi chú bán hàng</small>
            <strong>{order.salesNote || "Không có"}</strong>
          </div>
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
            <small>Ghi chú Thu Mua</small>
            <strong>{order.procurementNote || "Không có"}</strong>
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

          {!ctx.deliveryReadOnly && order.orderDelivery === OrderDelivery.DELIVERY && order.orderStatus === OrderStatus.DELIVERED && (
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

          {order.parentOrderId == null && paymentPhotos.length > 0 && (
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

      {/* Thẻ Khiếu nại (chỉ hiển thị trên đơn gốc khi có quyền tạo hoặc có phiếu trong phạm vi xem) */}
      {order.parentOrderId == null && (ctx.canCreateComplaint || (ctx.canViewComplaints && (order.complaints?.length ?? 0) > 0)) && (
        <OrderComplaintsSection
          orderId={order.id}
          orderCode={order.orderCode}
          complaints={order.complaints ?? []}
          canCreate={ctx.canCreateComplaint}
        />
      )}
    </div>
  );
}
