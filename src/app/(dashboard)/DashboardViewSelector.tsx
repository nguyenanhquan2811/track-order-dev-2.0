import Link from "next/link";
import { dashboardOverviewHref } from "./dashboardLocation";
import styles from "./page.module.css";

export default function DashboardViewSelector({ current, canOverview, workHref, dates }: {
  current: "overview" | "work";
  canOverview: boolean;
  workHref: string | null;
  dates: Record<string, string>;
}) {
  if (!(canOverview && workHref)) return null;

  return <nav className={styles.viewNav} aria-label="Màn hình Dashboard">
    <div className={styles.viewSelector}>
      {canOverview && <Link href={dashboardOverviewHref(dates)} prefetch={false}
        aria-current={current === "overview" ? "page" : undefined}>Tổng quan</Link>}
      {workHref && <Link href={workHref} prefetch={false}
        aria-current={current === "work" ? "page" : undefined}>Công việc của tôi</Link>}
    </div>
  </nav>;
}
