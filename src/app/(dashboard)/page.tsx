import type { CSSProperties, ReactNode } from "react";
import { OrderStatus } from "@prisma/client";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CreditCard,
  Inbox,
  Layers,
  Package,
  ShoppingBag,
  Truck,
} from "lucide-react";
import styles from "./page.module.css";
import { formatDateTime } from "@/shared/utils/dateTime";
import { getDashboardStats } from "@/modules/orders/queries";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import DashboardDateFilter from "./DashboardDateFilter";
import { STATUS_COLORS, STATUS_LABELS, STATUS_TEXT_COLORS } from "@/modules/orders/transitions";
import DashboardRealtimeRefresh from "./DashboardRealtimeRefresh";
import { vietnamDateRange } from "@/shared/utils/timezone";

type ChartSegment = {
  label: string;
  value: number;
  color: string;
  href: string;
};

const STATUS_ORDER = [
  OrderStatus.CREATED,
  OrderStatus.NO_STOCK,
  OrderStatus.PREPARING,
  OrderStatus.PREPARED,
  OrderStatus.DELIVERING,
  OrderStatus.DELIVERED,
  OrderStatus.CANCELLED,
] as const;

function chartTotal(segments: ChartSegment[]) {
  return segments.reduce((total, segment) => total + segment.value, 0);
}

function chartPercent(value: number, total: number) {
  return total === 0 ? 0 : Math.round((value / total) * 100);
}

function donutStyle(segments: ChartSegment[]): CSSProperties {
  const total = chartTotal(segments);
  if (total === 0) {
    return { background: "conic-gradient(var(--color-bg) 0turn 1turn)" };
  }

  let currentAngle = 0;
  const stops = segments.map((segment) => {
    const start = currentAngle;
    currentAngle += (segment.value / total) * 360;
    return `${segment.color} ${start}deg ${currentAngle}deg`;
  });

  return { background: `conic-gradient(${stops.join(", ")})` };
}

function displayDate(value: string) {
  return value.split("-").reverse().join("/");
}

function displayShortDate(value: string) {
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

function DonutChart({
  title,
  icon,
  total,
  segments,
  description,
  detail,
}: {
  title: string;
  icon: ReactNode;
  total: number;
  segments: ChartSegment[];
  description: string;
  detail?: ReactNode;
}) {
  const segmentTotal = chartTotal(segments);
  const accessibleSummary = segments.map((segment) => `${segment.label}: ${segment.value}`).join(", ");

  return (
    <article className={styles.chartCard}>
      <div className={styles.chartHeader}>
        <div>
          <h3 className={styles.chartTitle}>{title}</h3>
          <p className={styles.chartDescription}>{description}</p>
        </div>
        <span className={styles.chartIcon} aria-hidden="true">{icon}</span>
      </div>

      <div className={styles.donutBody}>
        <div
          className={styles.donut}
          style={donutStyle(segments)}
          role="img"
          aria-label={total === 0 ? `${title}: chưa có đơn hàng` : `${title}. ${accessibleSummary}`}
        >
          <div className={styles.donutCenter}>
            <strong>{total}</strong>
            <span>đơn</span>
          </div>
        </div>

        <div className={styles.chartLegend}>
          {segments.map((segment) => (
            <Link key={segment.label} href={segment.href} className={styles.legendLink} prefetch={false}>
              <span className={styles.legendMarker} style={{ backgroundColor: segment.color }} />
              <span className={styles.legendLabel}>{segment.label}</span>
              <strong>{segment.value}</strong>
              <span className={styles.legendPercent}>{chartPercent(segment.value, segmentTotal)}%</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </div>

      <div className={styles.chartFooter}>
        <span>{detail}</span>
        <span>Chọn phân loại để xem chi tiết</span>
      </div>
    </article>
  );
}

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

  const stats = await getDashboardStats(actor, startInclusive, endExclusive, 100);
  const {
    totalOrders,
    slaViolatedOrders,
    notHaveStockOrders,
    paidOrders,
    awaitApprovalPaymentOrders,
    unpaidOrders,
    deliveryOrdersCount,
    selfPickupOrdersCount,
    allPendingOrders,
    allUnpaidOrders,
    statusDistribution,
    dailyOrderStats,
    recentOrders,
  } = stats;

  const startDate = displayDate(startDateStr);
  const endDate = displayDate(endDateStr);
  const isSingleDay = startDateStr === endDateStr;
  const dateRangeLabel = isSingleDay ? `Hôm nay (${startDate})` : `${startDate} – ${endDate}`;
  const dateQuery = `startDate=${startDateStr}&endDate=${endDateStr}`;
  const maxDailyTotal = Math.max(...dailyOrderStats.map((day) => day.totalOrders), 1);

  const statusSegments: ChartSegment[] = STATUS_ORDER.map((status) => ({
    label: STATUS_LABELS[status],
    value: statusDistribution[status],
    color: STATUS_COLORS[status],
    href: `/orders?${dateQuery}&status=${status}`,
  }));

  const paymentSegments: ChartSegment[] = [
    {
      label: "Đã thu tiền",
      value: paidOrders,
      color: "var(--color-paid-text)",
      href: `/orders?${dateQuery}&taskStatus=paid`,
    },
    {
      label: "Cần thu tiền",
      value: unpaidOrders,
      color: "var(--color-unpaid-text)",
      href: `/orders?${dateQuery}&taskStatus=unpaid`,
    },
  ];

  const deliverySegments: ChartSegment[] = [
    {
      label: "Giao tận nơi",
      value: deliveryOrdersCount,
      color: "var(--color-status-delivering-bg)",
      href: `/orders?${dateQuery}&orderDelivery=DELIVERY`,
    },
    {
      label: "Khách tự lấy",
      value: selfPickupOrdersCount,
      color: "var(--color-status-preparing-bg)",
      href: `/orders?${dateQuery}&orderDelivery=SELF_PICKUP`,
    },
  ];

  return (
    <section className={styles.page}>
      <DashboardRealtimeRefresh />

      <header className={styles.hero}>
        <div className={styles.heroInfo}>
          <p className={styles.eyebrow}>Theo dõi đơn hàng</p>
          <h1 className={styles.title}>
            <Layers size={26} className={styles.titleIcon} />
            Tổng quan vận hành
          </h1>
          <p className={styles.description}>
            Xin chào <strong>{actor.name}</strong>. Xem nhanh khối lượng đơn, trạng thái hiện tại và các việc cần ưu tiên.
          </p>
        </div>
        <DashboardDateFilter defaultStartDate={startDateStr} defaultEndDate={endDateStr} />
      </header>

      <section aria-labelledby="priority-title">
        <div className={styles.sectionHeader}>
          <div>
            <p className={styles.sectionEyebrow}>Ưu tiên xử lý</p>
            <h2 id="priority-title" className={styles.sectionTitle}>
              <AlertTriangle size={18} aria-hidden="true" />
              Các đơn cần lưu ý
            </h2>
          </div>
          <span className={styles.sectionBadge}>Tồn đọng &amp; rủi ro</span>
        </div>

        <div className={styles.actionGrid}>
          <Link href="/orders?taskStatus=action_needed" className={`${styles.actionCard} ${styles.actionDanger}`} prefetch={false}>
            <span className={styles.actionIcon}><AlertTriangle size={20} aria-hidden="true" /></span>
            <span className={styles.actionCopy}>
              <strong>Đơn tồn đọng</strong>
              <span>Chưa hoàn thành hoặc chưa hủy trong phạm vi được xem</span>
            </span>
            <span className={styles.actionValue}>{allPendingOrders}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>

          <Link href="/orders?taskStatus=unpaid" className={`${styles.actionCard} ${styles.actionWarning}`} prefetch={false}>
            <span className={styles.actionIcon}><CreditCard size={20} aria-hidden="true" /></span>
            <span className={styles.actionCopy}>
              <strong>Chưa thu tiền</strong>
              <span>Gồm công nợ, trả sau và chờ duyệt trong phạm vi được xem</span>
            </span>
            <span className={styles.actionValue}>{allUnpaidOrders}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>

          <Link href={`/orders?${dateQuery}&sla=late`} className={`${styles.actionCard} ${styles.actionDanger}`} prefetch={false}>
            <span className={styles.actionIcon}><AlertCircle size={20} aria-hidden="true" /></span>
            <span className={styles.actionCopy}>
              <strong>Trễ hạn SLA</strong>
              <span>Trong kỳ đang xem: {dateRangeLabel}</span>
            </span>
            <span className={styles.actionValue}>{slaViolatedOrders}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>

          <Link href={`/orders?${dateQuery}&status=NO_STOCK`} className={`${styles.actionCard} ${styles.actionWarning}`} prefetch={false}>
            <span className={styles.actionIcon}><Package size={20} aria-hidden="true" /></span>
            <span className={styles.actionCopy}>
              <strong>Chưa có hàng</strong>
              <span>Trong kỳ đang xem: {dateRangeLabel}</span>
            </span>
            <span className={styles.actionValue}>{notHaveStockOrders}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section aria-labelledby="overview-title">
        <div className={styles.sectionHeader}>
          <div>
            <p className={styles.sectionEyebrow}>Theo kỳ lọc</p>
            <h2 id="overview-title" className={styles.sectionTitle}>
              <Package size={18} aria-hidden="true" />
              Toàn cảnh đơn hàng
            </h2>
          </div>
          <span className={styles.sectionBadge}>{dateRangeLabel}</span>
        </div>

        <div className={styles.overviewGrid}>
          <article className={styles.trendCard}>
            <div className={styles.chartHeader}>
              <div>
                <h3 className={styles.chartTitle}>Nhịp tạo đơn theo ngày</h3>
                <p className={styles.chartDescription}>
                  Mỗi cột là số đơn được tạo trong ngày; màu sắc thể hiện trạng thái hiện tại của các đơn đó.
                </p>
              </div>
              <Link href={`/orders?${dateQuery}`} className={styles.totalLink} prefetch={false}>
                <strong>{totalOrders}</strong>
                <span>tổng đơn</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {dailyOrderStats.length === 0 ? (
              <div className={styles.chartEmpty}>
                <Inbox size={32} aria-hidden="true" />
                <p>Chưa có đơn phát sinh trong kỳ này.</p>
              </div>
            ) : (
              <div className={styles.trendScroll}>
                <div
                  className={`${styles.trendBars} ${dailyOrderStats.length > 22 ? styles.trendDense : dailyOrderStats.length > 14 ? styles.trendCompact : ""}`}
                  style={{ "--trend-columns": dailyOrderStats.length } as CSSProperties}
                >
                  {dailyOrderStats.map((day) => {
                    const barHeight = Math.max(1, (day.totalOrders / maxDailyTotal) * 100);
                    const detail = STATUS_ORDER
                      .filter((status) => day.statusCounts[status] > 0)
                      .map((status) => `${STATUS_LABELS[status]}: ${day.statusCounts[status]}`)
                      .join(", ");

                    const dayDateStr = day.date;
                    const dayQuery = `startDate=${dayDateStr}&endDate=${dayDateStr}`;

                    return (
                      <Link
                        key={dayDateStr}
                        href={`/orders?${dayQuery}`}
                        className={styles.trendDay}
                        prefetch={false}
                        title={`Ngày ${displayDate(dayDateStr)}: ${day.totalOrders} đơn${detail ? ` (${detail})` : ""}. Bấm để xem trên bảng đơn hàng.`}
                        aria-label={`Ngày ${displayDate(dayDateStr)}: ${day.totalOrders} đơn. Xem trên bảng đơn hàng.`}
                      >
                        <div
                          className={styles.trendTrack}
                        >
                          <div className={styles.trendStack} style={{ height: `${barHeight}%` }}>
                            {STATUS_ORDER.map((status) => day.statusCounts[status] > 0 && (
                              <span
                                key={status}
                                className={styles.trendSegment}
                                style={{ backgroundColor: STATUS_COLORS[status], flexGrow: day.statusCounts[status] }}
                              />
                            ))}
                          </div>
                        </div>
                        <strong>{day.totalOrders}</strong>
                        <time dateTime={dayDateStr}>{displayShortDate(dayDateStr)}</time>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            <p className={styles.trendHint}>
              Mở <Link href={`/orders?${dateQuery}`} prefetch={false}>danh sách toàn bộ đơn trong kỳ</Link> để tiếp tục lọc theo ngày, trạng thái hoặc người phụ trách.
            </p>
          </article>

          <DonutChart
            title="Trạng thái đơn"
            icon={<Package size={18} />}
            total={totalOrders}
            segments={statusSegments}
            description="Phân bố theo trạng thái đang lưu trong cơ sở dữ liệu."
            detail="Các phần màu tương ứng với trạng thái đơn"
          />
        </div>
      </section>

      <section aria-labelledby="classification-title">
        <div className={styles.sectionHeader}>
          <div>
            <p className={styles.sectionEyebrow}>Phân loại nhanh</p>
            <h2 id="classification-title" className={styles.sectionTitle}>
              <ShoppingBag size={18} aria-hidden="true" />
              Thanh toán &amp; cách nhận hàng
            </h2>
          </div>
          <span className={styles.sectionBadge}>Chọn mục để mở danh sách</span>
        </div>

        <div className={styles.classificationGrid}>
          <DonutChart
            title="Tình trạng thanh toán"
            icon={<CreditCard size={18} />}
            total={totalOrders}
            segments={paymentSegments}
            description="Tỷ lệ đơn đã thu tiền so với các đơn còn cần theo dõi."
            detail={
              <>
                Trong số cần thu có <Link href={`/orders?${dateQuery}&paymentStatus=AWAIT_APPROVAL`} prefetch={false}>{awaitApprovalPaymentOrders} đơn chờ duyệt</Link>.
              </>
            }
          />

          <DonutChart
            title="Hình thức nhận hàng"
            icon={<Truck size={18} />}
            total={totalOrders}
            segments={deliverySegments}
            description="So sánh số đơn giao tận nơi và đơn khách đến nhận."
            detail="Phân loại theo phương thức giao hàng đã chọn"
          />
        </div>
      </section>

      <section className={styles.recentOrdersSection} aria-labelledby="recent-orders-title">
        <div className={styles.recentHeader}>
          <div>
            <p className={styles.sectionEyebrow}>Danh sách mới nhất</p>
            <h2 id="recent-orders-title" className={styles.recentTitle}>
              {isSingleDay ? `Đơn hàng hôm nay (${startDate})` : `Đơn hàng từ ${startDate} đến ${endDate}`}
              <span className={styles.recentCountBadge}>{recentOrders.length} đơn</span>
            </h2>
          </div>
          <Link href={`/orders?${dateQuery}`} className={styles.viewAllLink} prefetch={false}>
            Xem toàn bộ trong kỳ <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <div className={styles.chartEmpty}>
            <Inbox size={36} aria-hidden="true" />
            <p>Chưa có đơn hàng nào trong khoảng thời gian này.</p>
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
                    <td><Link href={`/orders/${order.id}`} className={styles.orderCodeLink} prefetch={false}>{order.orderCode}</Link></td>
                    <td><span className={styles.customerName}>{order.customerName}</span></td>
                    <td>
                      <span
                        className={styles.statusBadge}
                        style={{ backgroundColor: STATUS_COLORS[order.orderStatus], color: STATUS_TEXT_COLORS[order.orderStatus] }}
                      >
                        {STATUS_LABELS[order.orderStatus]}
                      </span>
                    </td>
                    <td><span className={styles.deliveryPerson}>{order.deliveryPerson?.name || "—"}</span></td>
                    <td><span className={styles.dateCell}>{formatDateTime(order.createdAt)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
