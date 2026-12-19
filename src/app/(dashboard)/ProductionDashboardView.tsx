import Link from "next/link";
import { getProductionDashboard } from "@/modules/orders/productionQueries";
import {
  getDashboardWork, type DashboardSla, type DashboardWorkGroup,
  type DashboardWorkInput, type DashboardWorkStage,
} from "@/modules/orders/queries";

import { vietnamDashboardDateRange } from "@/shared/utils/timezone";
import DashboardDateFilter from "./DashboardDateFilter";
import DashboardRealtimeRefresh from "./DashboardRealtimeRefresh";
import { dashboardHref, dashboardLocation, dashboardOverviewHref, GROUP_LABELS, SLA_LABELS, STAGE_LABELS, type DashboardSearchParams } from "./dashboardLocation";
import styles from "./dashboard-monitoring.module.css";

const SLA_TONE: Record<DashboardSla, string> = {
  overdue: styles.danger, "due-soon": styles.warning, "outside-window": styles.neutral, unavailable: styles.neutral,
};

const DEPARTMENT: Record<DashboardWorkStage, string> = {
  PREPARING: "Điều phối",
  CREATED: "Điều phối", AWAITING_CUT_ORDER: "Sales", CUT_ORDER_CREATED: "Thu mua", SUPPLIER_ORDERED: "Thu mua",
  PULLING: "Kho", WAREHOUSE_RECEIVED: "Điều phối", CUTTING: "Điều phối", CUT: "Điều phối", DISPATCH: "Điều phối",
  START: "Giao nhận", FINISH: "Giao nhận", PICKUP: "Giao nhận", COORDINATION: "Chưa xác định",
};


export function DashboardLoading({ title }: { title: string }) {
  return <section className={styles.hero} aria-busy="true"><h2>{title}</h2><p role="status">Đang tải dữ liệu…</p></section>;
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
          <div className={styles.metricRow}><span>Giao tận nơi</span><strong>{data.deliveryCounts.DELIVERY}</strong></div>
          <div className={styles.metricRow}><span>Khách tự lấy</span><strong>{data.deliveryCounts.SELF_PICKUP}</strong></div>
          <p>Việc đang mở thuộc các đơn tạo trong kỳ, trong phạm vi hiện tại.</p>
        </section>
      </div>
    </>}
  </>;
}

async function MonitorQueue({ work, dates }: {
  work: DashboardWorkInput; dates: Record<string, string>;
}) {
  const { q, stage, sla, group = "needs" } = work;
  const hrefFor = (params: DashboardWorkInput) => dashboardHref("/monitoring", dates, params);
  const currentHref = hrefFor(work);
  const data = await getDashboardWork(work).catch(() => null);
  if (!data) return <LoadError href={currentHref} />;
  const byDepartment = new Map<string, number>();
  for (const [step, count] of Object.entries(data.stageCounts) as [DashboardWorkStage, number][]) {
    if (count) byDepartment.set(DEPARTMENT[step], (byDepartment.get(DEPARTMENT[step]) ?? 0) + count);
  }

  return <>
    <nav className={styles.summaryStrip} aria-label="Nhóm công việc giám sát">
      {(Object.keys(GROUP_LABELS) as DashboardWorkGroup[]).map((key) => (
        <Link key={key} href={hrefFor({ q, group: key })} prefetch={false} className={styles.slaFilter}
          aria-current={group === key ? "page" : undefined}>
          <span>{GROUP_LABELS[key]}</span><strong>{data.counts[key]}</strong>
        </Link>
      ))}
    </nav>
    {group !== "done" && <div className={styles.summaryStrip} aria-label="Số việc theo SLA">
      {(Object.keys(SLA_LABELS) as DashboardSla[]).map((key) => (
        <Link key={key} href={hrefFor({ q, group, stage, sla: key })} prefetch={false}
          aria-current={sla === key ? "true" : undefined} className={`${styles.slaFilter} ${SLA_TONE[key]}`}>
          <span>{SLA_LABELS[key]}</span><strong>{data.slaCounts[key]}</strong>
        </Link>
      ))}
    </div>}
    {byDepartment.size > 0 && <details className={styles.metricCard}>
      <summary>Khối lượng theo bộ phận</summary>
      {[...byDepartment].map(([department, count]) => <div key={department} className={styles.metricRow}>
        <span>{department}</span><strong>{count}</strong>
      </div>)}
      <p>Tổng theo nhóm, mã đơn và SLA đang lọc; gồm mọi bước phù hợp.</p>
    </details>}
  </>;
}

export function ProductionDashboardView({ mode, searchParams = {}, embedded = false }: {
  mode: "overview" | "monitoring"; searchParams?: DashboardSearchParams; embedded?: boolean;
}) {
  const { work, dates } = dashboardLocation(searchParams);
  return <section className={styles.page} id={mode === "monitoring" ? "giam-sat" : undefined}>
    {!embedded && <DashboardRealtimeRefresh />}
    {!embedded && <Link href={dashboardOverviewHref(dates)} prefetch={false} className={styles.secondaryLink}>← Về Dashboard</Link>}
    <header className={styles.hero}>
      <div>
        <p className={styles.eyebrow}>{mode === "overview" ? "Theo dõi sản xuất" : "Tóm tắt công việc"}</p>
        {mode === "overview" ? <h2>Báo cáo sản xuất</h2> : embedded ? <h2>Giám sát vận hành</h2> : <h1>Giám sát vận hành</h1>}
        <p>{mode === "overview" ? "Thống kê sản xuất trong phạm vi được xem." : "Xem khối lượng trong phạm vi giám sát. Việc đang chờ bao gồm cả đơn từ ngày trước."}</p>
      </div>
    </header>
    {mode === "overview" ? <Summary dates={dates} retryHref={dashboardOverviewHref(dates)} /> : <MonitorQueue work={work} dates={dates} />}
  </section>;
}
