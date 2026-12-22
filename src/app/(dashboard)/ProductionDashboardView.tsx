import { getProductionDashboard } from "@/modules/orders/productionQueries";
import type { DashboardSla, DashboardWorkStage } from "@/modules/orders/queries";
import Loading from "@/shared/components/Loading";

import { vietnamDashboardDateRange } from "@/shared/utils/timezone";
import DashboardDateFilter from "./DashboardDateFilter";
import DashboardRealtimeRefresh from "./DashboardRealtimeRefresh";
import { dashboardLocation, dashboardOverviewHref, SLA_LABELS, STAGE_LABELS, type DashboardSearchParams } from "./dashboardLocation";
import styles from "./dashboard-monitoring.module.css";

const SLA_TONE: Record<DashboardSla, string> = {
  overdue: styles.danger, "due-soon": styles.warning, "outside-window": styles.neutral, unavailable: styles.neutral,
};

export function DashboardLoading({ title }: { title: string }) {
  return (
    <section className={styles.hero} aria-busy="true">
      <h2>{title}</h2>
      <Loading variant="section" label="Đang tải dữ liệu…" />
    </section>
  );
}

function LoadError({ href }: { href: string }) {
  return <div className={styles.queueCard} role="alert">
    <p>Không thể tải dữ liệu lúc này.</p>
    <a href={href} className={styles.refreshLink}>Thử lại</a>
  </div>;
}

async function Summary({ dates, retryHref }: { dates: Record<string, string>; retryHref: string }) {
  const range = vietnamDashboardDateRange(dates.period, dates.startDate, dates.endDate);
  const data = await getProductionDashboard(dates).catch(() => null);
  return <>
    <DashboardDateFilter defaultStartDate={range.startDate} defaultEndDate={range.endDate} defaultPeriod={range.period} />
    {!data ? <LoadError href={retryHref} /> : <>
      {data.matchedCount === 0 && <p role="status">Không có đơn trong kỳ và phạm vi được xem.</p>}
      <section className={styles.summaryGrid} aria-label="Tổng quan sản xuất theo bước">
        {Object.entries(data.stageCounts).map(([stage, count]) => (
          <article key={stage} className={styles.summaryCard}>
            <span>{STAGE_LABELS[stage as DashboardWorkStage]}</span><strong>{count}</strong>
          </article>
        ))}
      </section>
      <div className={styles.metricsGrid}>
        <section className={styles.metricCard} aria-labelledby="production-sla-title">
          <h2 id="production-sla-title">SLA trong phạm vi sản xuất</h2>
          {Object.entries(data.slaCounts).map(([group, count]) => (
            <div key={group} className={styles.metricRow}>
              <span className={SLA_TONE[group as DashboardSla]}>{SLA_LABELS[group as DashboardSla]}</span><strong>{count}</strong>
            </div>
          ))}
        </section>
        <section className={styles.metricCard} aria-labelledby="production-delivery-title">
          <h2 id="production-delivery-title">Hình thức nhận hàng</h2>
          <div className={styles.metricRow}><span>Vận chuyển</span><strong>{data.deliveryCounts.DELIVERY}</strong></div>
          <div className={styles.metricRow}><span>Khách lấy</span><strong>{data.deliveryCounts.SELF_PICKUP}</strong></div>
          <p>Việc đang mở thuộc các đơn tạo trong kỳ, trong phạm vi hiện tại.</p>
        </section>
      </div>
    </>}
  </>;
}

export function ProductionDashboardView({ searchParams = {}, embedded = false }: {
  mode?: "overview"; searchParams?: DashboardSearchParams; embedded?: boolean;
}) {
  const { dates } = dashboardLocation(searchParams);
  return <section className={styles.page}>
    {!embedded && <DashboardRealtimeRefresh />}
    <header className={styles.hero}>
      <div>
        <p className={styles.eyebrow}>Theo dõi sản xuất</p>
        <h2>Báo cáo sản xuất</h2>
        <p>Thống kê sản xuất trong phạm vi được xem.</p>
      </div>
    </header>
    <Summary dates={dates} retryHref={dashboardOverviewHref(dates)} />
  </section>;
}
