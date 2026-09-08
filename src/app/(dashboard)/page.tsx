import styles from "./page.module.css";
import { formatDateTime } from "@/shared/utils/dateTime";
import Link from "next/link";
import {
  Package,
  Truck,
  CheckCircle,
  Clock,
  AlertTriangle,
  CreditCard,
  ShoppingBag,
  ArrowRight,
  AlertCircle,
  Inbox,
  Layers,
} from "lucide-react";
import { getDashboardStats } from "@/modules/orders/queries";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import DashboardDateFilter from "./DashboardDateFilter";
import { STATUS_LABELS, STATUS_COLORS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import DashboardRealtimeRefresh from "./DashboardRealtimeRefresh";
import { vietnamDateRange } from "@/shared/utils/timezone";

export default async function DashboardHomePage({
  searchParams,
}: {
  searchParams: Promise<{ startDate?: string; endDate?: string }>;
}) {
  const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.DASHBOARD.PAGE_VIEW, undefined);
  const params = await searchParams;

  const {
    startDate: startDateStr,
    endDate: endDateStr,
    startInclusive,
    endExclusive,
  } = vietnamDateRange(params.startDate, params.endDate);

  const stats = await getDashboardStats(
    actor,
    startInclusive,
    endExclusive,
    100,
  );
  const {
    totalOrders,
    deliveringOrders,
    deliveredOrders,
    pendingOrders,
    slaViolatedOrders,
    notHaveStockOrders,
    paidOrders,
    awaitApprovalPaymentOrders,
    unpaidOrders,
    deliveryOrdersCount,
    selfPickupOrdersCount,
    allPendingOrders,
    allUnpaidOrders,
    recentOrders,
  } = stats;

  const displayDate = (value: string) => value.split("-").reverse().join("/");
  const startDate = displayDate(startDateStr);
  const endDate = displayDate(endDateStr);
  const isSingleDay = startDateStr === endDateStr;

  return (
    <section className={styles.page}>
      <DashboardRealtimeRefresh />

      {/* 1. HERO HEADER */}
      <div className={styles.hero}>
        <div className={styles.heroInfo}>
          <h1 className={styles.title}>
            <Layers size={26} className={styles.titleIcon} />
            Tổng quan hệ thống
          </h1>
          <p className={styles.description}>
            Xin chào <strong>{actor.name}</strong>, dưới đây là tình hình hoạt động của các đơn hàng trong hệ thống.
          </p>
        </div>
        <DashboardDateFilter defaultStartDate={startDateStr} defaultEndDate={endDateStr} />
      </div>

      {/* 2. CẢNH BÁO TỒN ĐỌNG TOÀN HỆ THỐNG (TOÀN THỜI GIAN) */}
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>
          <AlertTriangle size={18} color="var(--color-danger)" />
          Cảnh báo tồn đọng toàn hệ thống
        </h2>
        <span className={styles.sectionBadge}>Tích luỹ toàn thời gian</span>
      </div>

      <div className={styles.backlogGrid}>
        {/* Đơn tồn đọng cần xử lý */}
        <Link
          href="/orders?taskStatus=action_needed"
          className={`${styles.backlogCard} ${allPendingOrders > 0 ? styles.backlogCardDanger : ""}`}
          prefetch={false}
        >
          <div className={styles.backlogInfo}>
            <div className={styles.backlogIconWrapper}>
              <AlertTriangle size={22} style={{ flexShrink: 0 }} />
            </div>
            <div className={styles.backlogTitleGroup}>
              <h3 className={styles.backlogTitle}>Tất cả đơn tồn đọng cần xử lý</h3>
              <p className={styles.backlogSubtitle}>Đơn chưa hoàn thành hoặc chưa hủy trên toàn hệ thống</p>
            </div>
          </div>
          <p className={styles.backlogValue}>{allPendingOrders}</p>
        </Link>

        {/* Đơn chưa thanh toán thành công */}
        <Link
          href="/orders?taskStatus=unpaid"
          className={`${styles.backlogCard} ${allUnpaidOrders > 0 ? styles.backlogCardDanger : ""}`}
          prefetch={false}
        >
          <div className={styles.backlogInfo}>
            <div className={styles.backlogIconWrapper}>
              <CreditCard size={22} style={{ flexShrink: 0 }} />
            </div>
            <div className={styles.backlogTitleGroup}>
              <h3 className={styles.backlogTitle}>Tất cả đơn chưa thu tiền</h3>
              <p className={styles.backlogSubtitle}>Bao gồm chưa xác nhận, công nợ, trả sau và chờ duyệt</p>
            </div>
          </div>
          <p className={styles.backlogValue}>{allUnpaidOrders}</p>
        </Link>
      </div>

      {/* 3. THỐNG KÊ VÒNG ĐỜI THEO KỲ LỌC */}
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>
          <Package size={18} color="var(--color-primary)" />
          Vòng đời đơn hàng
        </h2>
        <span className={styles.sectionBadge}>
          {isSingleDay ? `Hôm nay (${startDate})` : `${startDate} – ${endDate}`}
        </span>
      </div>

      <div className={styles.kpiGrid}>
        {/* 1. Tổng đơn hàng */}
        <Link
          href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}`}
          className={styles.kpiCard}
          prefetch={false}
        >
          <div className={styles.kpiTop}>
            <h3 className={styles.kpiLabel}>Tổng đơn hàng</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{ backgroundColor: "rgba(3, 105, 161, 0.1)", color: "var(--color-primary)" }}
            >
              <Package size={20} style={{ flexShrink: 0 }} />
            </div>
          </div>
          <p className={styles.kpiValue}>{totalOrders}</p>
          <div className={styles.kpiFooter}>
            <span>Tổng số đơn trong kỳ</span>
            <ArrowRight size={14} style={{ flexShrink: 0 }} />
          </div>
        </Link>

        {/* 2. Đang chờ xử lý */}
        <Link
          href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&taskStatus=action_needed`}
          className={styles.kpiCard}
          prefetch={false}
        >
          <div className={styles.kpiTop}>
            <h3 className={styles.kpiLabel}>Đang chờ xử lý</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{ backgroundColor: "rgba(139, 92, 246, 0.12)", color: "var(--color-purple)" }}
            >
              <Clock size={20} style={{ flexShrink: 0 }} />
            </div>
          </div>
          <p className={styles.kpiValue}>{pendingOrders}</p>
          <div className={styles.kpiFooter}>
            <span>Mới tạo & đang chuẩn bị</span>
            <ArrowRight size={14} style={{ flexShrink: 0 }} />
          </div>
        </Link>

        {/* 3. Đang vận chuyển */}
        <Link
          href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&status=DELIVERING`}
          className={styles.kpiCard}
          prefetch={false}
        >
          <div className={styles.kpiTop}>
            <h3 className={styles.kpiLabel}>Đang vận chuyển</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{ backgroundColor: "rgba(180, 101, 5, 0.12)", color: "var(--color-warning)" }}
            >
              <Truck size={20} style={{ flexShrink: 0 }} />
            </div>
          </div>
          <p className={styles.kpiValue}>{deliveringOrders}</p>
          <div className={styles.kpiFooter}>
            <span>Đang trên đường giao</span>
            <ArrowRight size={14} style={{ flexShrink: 0 }} />
          </div>
        </Link>

        {/* 4. Đã hoàn thành */}
        <Link
          href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&status=DELIVERED`}
          className={styles.kpiCard}
          prefetch={false}
        >
          <div className={styles.kpiTop}>
            <h3 className={styles.kpiLabel}>Đã hoàn thành</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{ backgroundColor: "rgba(112, 222, 186, 0.3)", color: "var(--color-paid-text)" }}
            >
              <CheckCircle size={20} style={{ flexShrink: 0 }} />
            </div>
          </div>
          <p className={styles.kpiValue}>{deliveredOrders}</p>
          <div className={styles.kpiFooter}>
            <span>Giao hàng thành công</span>
            <ArrowRight size={14} style={{ flexShrink: 0 }} />
          </div>
        </Link>
      </div>

      {/* 4. VẬN HÀNH & PHÂN LOẠI CHI TIẾT THEO KỲ LỌC */}
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>
          <ShoppingBag size={18} color="var(--color-rose)" />
          Vận hành & Phân loại chi tiết
        </h2>
        <span className={styles.sectionBadge}>Theo kỳ lọc</span>
      </div>

      <div className={styles.operationsGrid}>
        {/* 5. Đơn trễ hạn SLA */}
        <Link
          href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&sla=late`}
          className={`${styles.riskCard} ${slaViolatedOrders > 0 ? styles.riskCardDanger : ""}`}
          prefetch={false}
        >
          <div className={styles.kpiTop}>
            <h3 className={styles.kpiLabel}>Trễ hạn SLA</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{
                backgroundColor: slaViolatedOrders > 0 ? "rgba(185, 28, 28, 0.12)" : "var(--color-bg)",
                color: slaViolatedOrders > 0 ? "var(--color-danger)" : "var(--color-muted)",
              }}
            >
              <AlertTriangle size={20} style={{ flexShrink: 0 }} />
            </div>
          </div>
          <p className={`${styles.kpiValue} ${slaViolatedOrders > 0 ? styles.riskValueDanger : ""}`}>
            {slaViolatedOrders}
          </p>
          <div className={styles.kpiFooter}>
            <span>{slaViolatedOrders > 0 ? "Vượt quá thời hạn cam kết" : "Tiến độ đạt cam kết"}</span>
            {slaViolatedOrders > 0 ? (
              <span className={styles.riskBadge}>Cần xử lý</span>
            ) : (
              <span className={styles.safeBadge}>Bình thường</span>
            )}
          </div>
        </Link>

        {/* 6. Đơn chưa có hàng */}
        <Link
          href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&status=NO_STOCK`}
          className={`${styles.riskCard} ${notHaveStockOrders > 0 ? styles.riskCardDanger : ""}`}
          prefetch={false}
        >
          <div className={styles.kpiTop}>
            <h3 className={styles.kpiLabel}>Chưa có hàng</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{
                backgroundColor: notHaveStockOrders > 0 ? "rgba(185, 28, 28, 0.12)" : "var(--color-bg)",
                color: notHaveStockOrders > 0 ? "var(--color-danger)" : "var(--color-muted)",
              }}
            >
              <AlertCircle size={20} style={{ flexShrink: 0 }} />
            </div>
          </div>
          <p className={`${styles.kpiValue} ${notHaveStockOrders > 0 ? styles.riskValueDanger : ""}`}>
            {notHaveStockOrders}
          </p>
          <div className={styles.kpiFooter}>
            <span>{notHaveStockOrders > 0 ? "Đơn thiếu hàng xuất" : "Đủ tồn kho"}</span>
            {notHaveStockOrders > 0 ? (
              <span className={styles.riskBadge}>Thiếu hàng</span>
            ) : (
              <span className={styles.safeBadge}>Đủ hàng</span>
            )}
          </div>
        </Link>

        {/* 7. Thống kê thanh toán */}
        <article className={styles.breakdownCard}>
          <div className={styles.breakdownHeader}>
            <h3 className={styles.breakdownTitle}>Thanh toán</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{ backgroundColor: "rgba(3, 105, 161, 0.1)", color: "var(--color-primary)" }}
            >
              <CreditCard size={18} style={{ flexShrink: 0 }} />
            </div>
          </div>

          <div className={styles.breakdownList}>
            {/* Chưa thu */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&taskStatus=unpaid`}
              className={styles.breakdownItem}
              style={{
                backgroundColor: "var(--color-unpaid-bg)",
                color: "var(--color-unpaid-text)",
              }}
              prefetch={false}
            >
              <span>Chưa thu:</span>
              <strong className={styles.breakdownValue}>{unpaidOrders} đơn</strong>
            </Link>

            {/* Chờ duyệt */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&paymentStatus=AWAIT_APPROVAL`}
              className={styles.breakdownItem}
              style={{
                backgroundColor: "var(--color-await-bg)",
                color: "var(--color-await-text)",
              }}
              prefetch={false}
            >
              <span>Chờ duyệt:</span>
              <strong className={styles.breakdownValue}>{awaitApprovalPaymentOrders} đơn</strong>
            </Link>

            {/* Đã thu */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&taskStatus=paid`}
              className={styles.breakdownItem}
              style={{
                backgroundColor: "var(--color-paid-bg)",
                color: "var(--color-paid-text)",
              }}
              prefetch={false}
            >
              <span>Đã thu:</span>
              <strong className={styles.breakdownValue}>{paidOrders} đơn</strong>
            </Link>
          </div>
        </article>

        {/* 8. Thống kê hình thức nhận hàng */}
        <article className={styles.breakdownCard}>
          <div className={styles.breakdownHeader}>
            <h3 className={styles.breakdownTitle}>Hình thức nhận</h3>
            <div
              className={styles.kpiIconWrapper}
              style={{ backgroundColor: "rgba(244, 63, 94, 0.1)", color: "var(--color-rose)" }}
            >
              <ShoppingBag size={18} style={{ flexShrink: 0 }} />
            </div>
          </div>

          <div className={styles.breakdownList}>
            {/* Giao hàng */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&orderDelivery=DELIVERY`}
              className={styles.breakdownItem}
              style={{
                backgroundColor: "var(--color-status-delivering-bg)",
                color: "var(--color-status-delivering-text)",
              }}
              prefetch={false}
            >
              <span>Giao tận nơi:</span>
              <strong className={styles.breakdownValue}>{deliveryOrdersCount} đơn</strong>
            </Link>

            {/* Khách tự lấy */}
            <Link
              href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}&orderDelivery=SELF_PICKUP`}
              className={styles.breakdownItem}
              style={{
                backgroundColor: "var(--color-status-preparing-bg)",
                color: "var(--color-status-preparing-text)",
              }}
              prefetch={false}
            >
              <span>Khách tự lấy:</span>
              <strong className={styles.breakdownValue}>{selfPickupOrdersCount} đơn</strong>
            </Link>
          </div>
        </article>
      </div>

      {/* 5. DANH SÁCH ĐƠN HÀNG GẦN ĐÂY TRONG KỲ */}
      <div className={styles.recentOrdersSection}>
        <div className={styles.recentHeader}>
          <div className={styles.recentTitleGroup}>
            <h3 className={styles.recentTitle}>
              {isSingleDay
                ? `Đơn hàng hôm nay (${startDate})`
                : `Đơn hàng từ ${startDate} đến ${endDate}`}
            </h3>
            <span className={styles.recentCountBadge}>
              {recentOrders.length} đơn
            </span>
          </div>

          <Link
            href={`/orders?startDate=${startDateStr}&endDate=${endDateStr}`}
            className={styles.viewAllLink}
            prefetch={false}
          >
            Xem tất cả trong kỳ &rarr;
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className={styles.emptyState}>
            <Inbox size={40} color="var(--color-muted)" style={{ opacity: 0.6, flexShrink: 0 }} />
            <p style={{ margin: 0, fontWeight: 500 }}>Chưa có đơn hàng nào trong khoảng thời gian này.</p>
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Mã đơn</th>
                  <th>Khách hàng</th>
                  <th>Trạng thái</th>
                  <th>Người giao</th>
                  <th>Ngày tạo</th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.map((order) => (
                  <tr key={order.id} className={styles.tableRow}>
                    {/* Mã đơn */}
                    <td>
                      <Link
                        href={`/orders/${order.id}`}
                        className={styles.orderCodeLink}
                        prefetch={false}
                      >
                        {order.orderCode}
                      </Link>
                    </td>

                    {/* Khách hàng */}
                    <td>
                      <span className={styles.customerName}>{order.customerName}</span>
                    </td>

                    {/* Trạng thái */}
                    <td>
                      <span
                        className={styles.statusBadge}
                        style={{
                          backgroundColor: STATUS_COLORS[order.orderStatus],
                          color: STATUS_TEXT_COLORS[order.orderStatus],
                        }}
                      >
                        {STATUS_LABELS[order.orderStatus]}
                      </span>
                    </td>

                    {/* Người giao */}
                    <td>
                      <span className={styles.deliveryPerson}>
                        {order.deliveryPerson?.name || "—"}
                      </span>
                    </td>

                    {/* Ngày tạo */}
                    <td>
                      <span className={styles.dateCell}>
                        {formatDateTime(order.createdAt)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
