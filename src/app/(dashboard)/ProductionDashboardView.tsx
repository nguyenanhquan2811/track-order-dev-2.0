import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, RefreshCw } from "lucide-react";
import { getProductionDashboard } from "@/modules/orders/productionQueries";
import {
  getDashboardWork, type DashboardEffect, type DashboardSla, type DashboardWorkGroup,
  type DashboardWorkInput, type DashboardWorkItem, type DashboardWorkStage,
} from "@/modules/orders/queries";
import type { OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import { vietnamDashboardDateRange } from "@/shared/utils/timezone";
import DashboardDateFilter from "./DashboardDateFilter";
import DashboardRealtimeRefresh from "./DashboardRealtimeRefresh";
import { DashboardReturnFocus } from "./DashboardReturnFocus";
import { dashboardHref, dashboardLocation, GROUP_LABELS, SLA_LABELS, STAGE_LABELS, type DashboardSearchParams } from "./dashboardLocation";
import styles from "./dashboard-monitoring.module.css";

const SLA_TONE: Record<DashboardSla, string> = {
  overdue: styles.danger, "due-soon": styles.warning, "outside-window": styles.neutral, unavailable: styles.neutral,
};
const EFFECT_LABELS: Record<DashboardEffect, string> = {
  MARK_NO_STOCK: "Ghi nhận thiếu hàng", CREATE_CUT_ORDER: "Lập lệnh cắt",
  CONFIRM_SUPPLIER_ORDER: "Đặt nhà cung cấp", START_PULLING: "Bắt đầu kéo hàng",
  CONFIRM_WAREHOUSE_RECEIPT: "Xác nhận nhập kho", START_CUTTING: "Bắt đầu cắt",
  FINISH_CUTTING: "Xác nhận cắt xong", ASSIGNMENT: "Thay đổi người phụ trách",
  START: "Bắt đầu giao hàng", FINISH: "Hoàn tất giao hàng", PICKUP: "Bàn giao cho khách tự lấy",
};
const TASK_FOR_STAGE: Partial<Record<DashboardWorkStage, OrderActionTaskId>> = {
  CREATED: "missing", AWAITING_CUT_ORDER: "cut", DISPATCH: "dispatch", START: "start", FINISH: "finish", PICKUP: "pickup",
};
const DEPARTMENT: Record<DashboardWorkStage, string> = {
  CREATED: "Điều phối", AWAITING_CUT_ORDER: "Sales", CUT_ORDER_CREATED: "Thu mua", SUPPLIER_ORDERED: "Thu mua",
  PULLING: "Kho", WAREHOUSE_RECEIVED: "Điều phối", CUTTING: "Điều phối", CUT: "Điều phối", DISPATCH: "Điều phối",
  START: "Giao nhận", FINISH: "Giao nhận", PICKUP: "Giao nhận", COORDINATION: "Chưa xác định",
};
const localTime = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

function actionHref(item: DashboardWorkItem, returnTo: string) {
  const query = new URLSearchParams({ returnTo });
  if (item.caseId) return `/orders/production/${item.caseId}?${query}`;
  query.set("view", "actions");
  const task = item.stage && TASK_FOR_STAGE[item.stage];
  if (!task) return null;
  query.set("task", task);
  return `/orders/${item.orderId}?${query}`;
}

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

async function MonitorQueue({ work, path, dates }: {
  work: DashboardWorkInput; path: "/" | "/monitoring"; dates: Record<string, string>;
}) {
  const { q, stage, sla, cursor, group = "needs" } = work;
  const hrefFor = (params: DashboardWorkInput) => dashboardHref(path, dates, params);
  const currentHref = hrefFor(work);
  const data = await getDashboardWork(work).catch(() => null);
  if (!data) return <LoadError href={currentHref} />;
  const byDepartment = new Map<string, number>();
  for (const [step, count] of Object.entries(data.stageCounts) as [DashboardWorkStage, number][]) {
    if (count) byDepartment.set(DEPARTMENT[step], (byDepartment.get(DEPARTMENT[step]) ?? 0) + count);
  }

  return <>
    <nav className={styles.summaryStrip} aria-label="Nhóm công việc">
      {(Object.keys(GROUP_LABELS) as DashboardWorkGroup[]).map((key) => (
        <Link key={key} href={hrefFor({ q, group: key })} prefetch={false} aria-current={group === key ? "true" : undefined} className={styles.slaFilter}>
          <span>{GROUP_LABELS[key]}</span><strong>{data.counts[key]}</strong>
        </Link>
      ))}
    </nav>
    {group !== "done" && <div className={styles.summaryStrip} aria-label="Số việc theo SLA">
      {(Object.keys(SLA_LABELS) as DashboardSla[]).map((key) => (
        <Link key={key} href={hrefFor({ q, group, stage, sla: sla === key ? undefined : key })} prefetch={false}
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
    <section className={styles.queueCard} aria-labelledby="monitor-queue-title">
      <div className={styles.queueHeader}>
        <div>
          <h3 id="monitor-queue-title" tabIndex={-1}>{GROUP_LABELS[group]}</h3>
          <p aria-live="polite">{data.matchedCount} kết quả{group === "done" ? " · Giờ Việt Nam" : " · Gồm cả việc tồn từ ngày trước"}</p>
        </div>
        <a href={currentHref} className={styles.refreshLink}><RefreshCw size={15} aria-hidden="true" /> Làm mới</a>
      </div>
      <form key={`${group}:${q}:${stage}:${sla}`} action={path} method="get" className={styles.filters}>
        {Object.entries({ ...dates, group }).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className={styles.searchField}>Tìm mã đơn
          <input name="q" type="search" maxLength={64} defaultValue={q} placeholder="Nhập mã đơn" />
        </label>
        {group !== "done" && <>
          <label>Bước / bộ phận
            <select name="stage" defaultValue={stage ?? ""}>
              <option value="">Tất cả bước</option>
              {stage && data.stageCounts[stage] === undefined && <option value={stage}>{STAGE_LABELS[stage]} (0)</option>}
              {(Object.entries(data.stageCounts) as [DashboardWorkStage, number][]).map(([key, count]) =>
                <option key={key} value={key}>{STAGE_LABELS[key]} ({count})</option>)}
            </select>
          </label>
          <label>SLA
            <select name="sla" defaultValue={sla ?? ""}>
              <option value="">Tất cả nhóm SLA</option>
              {Object.entries(SLA_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </>}
        <button type="submit" className={styles.filterButton}>Lọc</button>
      </form>
      {data.items.length === 0 ? <div className={styles.emptyState} role="status">
        <AlertCircle size={22} aria-hidden="true" />
        <p>{q || stage || sla ? "Không có việc phù hợp bộ lọc trong phạm vi của bạn." : "Chưa có việc trong nhóm này."}</p>
      </div> : <ul className={styles.queueList}>
        {data.items.map((item) => {
          const href = group === "needs" ? actionHref(item, currentHref) : null;
          return <li key={item.key} id={item.key} tabIndex={-1} className={styles.queueItem}>
            <div className={styles.orderInfo}>
              <strong>{item.orderCode}</strong>
              <span>{item.effect ? EFFECT_LABELS[item.effect] : item.stage && STAGE_LABELS[item.stage]}</span>
            </div>
            {item.performedAt
              ? <time dateTime={item.performedAt}>{localTime.format(new Date(item.performedAt))}</time>
              : <span className={`${styles.slaBadge} ${SLA_TONE[item.sla]}`}>{SLA_LABELS[item.sla]}</span>}
            {href && <Link href={href} className={styles.openLink} prefetch={false} aria-label={`Mở tác vụ ${item.orderCode}`}>
              Mở tác vụ <ArrowRight size={15} aria-hidden="true" />
            </Link>}
          </li>;
        })}
      </ul>}
    </section>
    <DashboardReturnFocus />
    {(cursor || data.nextCursor) && <nav className={styles.pagination} aria-label="Phân trang công việc">
      {cursor ? <Link href={hrefFor({ ...work, cursor: undefined })} className={styles.secondaryLink} prefetch={false}><ArrowLeft size={15} aria-hidden="true" /> Trang đầu</Link> : <span aria-current="page">Trang đầu</span>}
      {data.nextCursor && <Link href={hrefFor({ ...work, cursor: data.nextCursor })} className={styles.secondaryLink} prefetch={false}>Trang sau <ArrowRight size={15} aria-hidden="true" /></Link>}
    </nav>}
  </>;
}

export function ProductionDashboardView({ mode, searchParams = {}, embedded = false }: {
  mode: "overview" | "monitoring"; searchParams?: DashboardSearchParams; embedded?: boolean;
}) {
  const { work, dates } = dashboardLocation(searchParams);
  const path = embedded ? "/" : "/monitoring";
  return <section className={styles.page} id={mode === "monitoring" ? "giam-sat" : undefined}>
    {!embedded && <DashboardRealtimeRefresh />}
    {!embedded && <Link href={dashboardHref("/", dates, work)} className={styles.secondaryLink}>← Về Dashboard</Link>}
    <header className={styles.hero}>
      <div>
        <p className={styles.eyebrow}>{mode === "overview" ? "Theo dõi sản xuất" : "Việc hôm nay"}</p>
        {mode === "overview" ? <h1>Tổng quan vận hành</h1> : embedded ? <h2>Giám sát vận hành</h2> : <h1>Giám sát vận hành</h1>}
        <p>{mode === "overview" ? "Thống kê sản xuất trong phạm vi được xem." : "Các công việc trong phạm vi quyền hiện tại; kỳ báo cáo không đổi hàng chờ."}</p>
      </div>
    </header>
    {mode === "overview" ? <Summary dates={dates} retryHref={dashboardHref("/", dates, work)} /> : <MonitorQueue work={work} path={path} dates={dates} />}
  </section>;
}
