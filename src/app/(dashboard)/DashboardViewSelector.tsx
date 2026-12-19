import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { dashboardHref, dashboardOverviewHref } from "./dashboardLocation";
import styles from "./page.module.css";

export default function DashboardViewSelector({ current, canOverview, workHref, canMonitor, dates }: {
  current: "overview" | "work";
  canOverview: boolean;
  workHref: string | null;
  canMonitor: boolean;
  dates: Record<string, string>;
}) {
  if (!canMonitor && !(canOverview && workHref)) return null;

  return <nav className={styles.viewNav} aria-label="Màn hình Dashboard">
    <div className={styles.viewSelector}>
      {canOverview && <Link href={dashboardOverviewHref(dates)} prefetch={false}
        aria-current={current === "overview" ? "page" : undefined}>Tổng quan</Link>}
      {workHref && <Link href={workHref} prefetch={false}
        aria-current={current === "work" ? "page" : undefined}>Công việc của tôi</Link>}
    </div>
    {canMonitor && <Link className={styles.monitorLink} href={dashboardHref("/monitoring", dates, {})} prefetch={false}>
      Giám sát <ArrowUpRight size={14} aria-hidden="true" />
    </Link>}
  </nav>;
}
