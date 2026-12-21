import { AlertCircle, Image as ImageIcon } from "lucide-react";
import styles from "./page.module.css";
import { PUBLIC_TRACKING_STATUS_LABELS, STATUS_COLORS } from "@/modules/orders/transitions";
import { PUBLIC_TRACKING_RATE_LIMIT, TRACKING_EXPIRY_DAYS } from "@/modules/tracking/constants";
import { getPublicOrderByToken } from "@/modules/tracking/queries";
import { formatDateTime } from "@/shared/utils/dateTime";
import { headers } from "next/headers";
import { consumeDistributedRateLimit } from "@/infrastructure/distributedRateLimit";
import { getClientIpFromHeaders } from "@/infrastructure/getClientIp";
import { ViewImageMulti } from "@/shared/components/order/OrderPhotos";
import { getPublicPaymentSnapshot, type PublicPaymentSnapshot } from "@/modules/payments/public";
import { PublicPaymentCard } from "@/modules/payments/client/PublicPaymentCard";

function errorView(message: string) {
  return (
    <div className={styles.page}>
      <div className={styles.card} style={{ maxWidth: "480px", textAlign: "center", padding: "2rem" }}>
        <div style={{ marginBottom: "1.5rem", color: "var(--color-danger)" }}>
          <AlertCircle size={48} strokeWidth={1.5} />
        </div>
        <h2 className={styles.title}>Không thể truy cập</h2>
        <p style={{ color: "var(--color-muted)", marginBottom: "1.5rem", lineHeight: 1.6 }}>{message}</p>
      </div>
    </div>
  );
}

export default async function PublicTrackingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const requestHeaders = await headers();
  const clientIp = getClientIpFromHeaders(requestHeaders);
  const rateLimit = await consumeDistributedRateLimit({
    identifier: clientIp,
    route: "public:tracking:page",
    ...PUBLIC_TRACKING_RATE_LIMIT,
  });
  if (!rateLimit.allowed) return errorView("Quá nhiều yêu cầu. Vui lòng thử lại sau.");
  const orderResult = await getPublicOrderByToken(token);
  if (!orderResult.success) return errorView(orderResult.error.message);
  const order = orderResult.data;
  let payment: PublicPaymentSnapshot | null = null;
  let paymentLoadFailed = false;
  try {
    const paymentResult = await getPublicPaymentSnapshot(token);
    if (paymentResult.success) payment = paymentResult.data;
    else if (paymentResult.error.status !== 404) paymentLoadFailed = true;
  } catch {
    paymentLoadFailed = true;
  }

  const isCancelled = order.orderStatus === "CANCELLED";
  const statusLabel = PUBLIC_TRACKING_STATUS_LABELS[order.orderStatus] ?? order.orderStatus;
  const statusColor = STATUS_COLORS[order.orderStatus] ?? "#6b7280";
  const bannerClass = order.orderStatus === "DELIVERED"
    ? styles.statusBannerDelivered
    : order.orderStatus === "DELIVERING"
      ? styles.statusBannerDelivering
      : styles.statusBannerDefault;
  const statusClass = order.orderStatus === "DELIVERED"
    ? styles.statusDelivered
    : order.orderStatus === "DELIVERING"
      ? styles.statusDelivering
      : styles.statusDefault;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div className={styles.brand}>TRACKING • PUBLIC</div>
        <h1 className={styles.title}>Theo dõi đơn hàng</h1>
        <p style={{ color: "var(--color-muted)", maxWidth: "420px", margin: "0.5rem auto 0" }}>
          {isCancelled
            ? "Đơn hàng này đã dừng xử lý."
            : `Link tự động hết hạn sau ${TRACKING_EXPIRY_DAYS} ngày kể từ khi giao hàng thành công.`}
        </p>
      </div>

      <div className={styles.card}>
        <div className={`${styles.statusBanner} ${bannerClass}`}>
          <div>
            <div className={styles.statusLabel}>TRẠNG THÁI HIỆN TẠI</div>
            <div className={`${styles.statusValue} ${statusClass}`}>{statusLabel}</div>
          </div>
          <div className={styles.orderCode}>{order.orderCode}</div>
        </div>

        <div className={styles.details}>
          <div className={styles.detailItem}>
            <div className={styles.detailLabel}>Khách hàng</div>
            <div className={styles.detailValue}>{order.customerName}</div>
          </div>
          {order.deliveryPerson && (
            <div className={styles.detailItem}>
              <div className={styles.detailLabel}>Người giao hàng</div>
              <div className={styles.detailValue}>{order.deliveryPerson.name}</div>
            </div>
          )}
          {!isCancelled && (
            <div className={styles.detailItem}>
              <div className={styles.detailLabel}>Hạn giao</div>
              <div className={styles.detailValue} style={{ color: statusColor }}>{formatDateTime(order.deadline)}</div>
            </div>
          )}
          {order.deliveryAddress && (
            <div className={`${styles.detailItem} ${styles.detailItemFull}`}>
              <div className={styles.detailLabel}>Địa chỉ giao hàng</div>
              <div className={styles.detailValue}>{order.deliveryAddress}</div>
            </div>
          )}
        </div>

        <div className={styles.photosSection}>
          <div className={styles.photosTitle}>
            <ImageIcon size={16} style={{ marginRight: "0.5rem" }} />
            HÌNH ẢNH MINH CHỨNG ({order.photos.length})
          </div>
          {order.photos.length > 0 ? (
            <ViewImageMulti
              filePaths={order.photos.map((photo) => photo.filePath)}
              thumbnailPaths={order.photos.map((photo) => photo.thumbnailPath)}
              photoIds={order.photos.map((photo) => photo.id)}
            />
          ) : (
            <div className={styles.noPhotos}>Chưa có hình ảnh minh chứng cho đơn hàng này.</div>
          )}
        </div>
      </div>

      {payment?.available && (
        <PublicPaymentCard trackingToken={token} initialSnapshot={payment} />
      )}
      {paymentLoadFailed && (
        <div className={styles.card} role="alert" style={{ maxWidth: "720px", marginTop: "1rem" }}>
          Chưa thể tải thông tin thanh toán. Vui lòng tải lại trang sau ít phút.
        </div>
      )}

      <div style={{ marginTop: "2rem", textAlign: "center", color: "var(--color-muted)", fontSize: "0.8rem", maxWidth: "420px" }}>
        Liên kết sẽ tự động hết hạn sau {TRACKING_EXPIRY_DAYS} ngày kể từ khi giao hàng thành công.
      </div>
    </div>
  );
}
