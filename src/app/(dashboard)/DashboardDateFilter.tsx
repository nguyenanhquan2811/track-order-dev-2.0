"use client";

import { useRouter } from "next/navigation";
import { useLoading } from "@/shared/context/LoadingContext";
import type { DashboardPeriod } from "@/shared/utils/timezone";
import { dashboardOverviewHref } from "./dashboardLocation";
import styles from "./dashboard-monitoring.module.css";

export default function DashboardDateFilter({ defaultStartDate, defaultEndDate, defaultPeriod }: {
  defaultStartDate: string; defaultEndDate: string; defaultPeriod: DashboardPeriod;
}) {
  const router = useRouter();
  const { startNavigation } = useLoading();
  function setPeriod(period: string, start?: string, end?: string) {
    const dates: Record<string, string> = { period };
    if (start) dates.startDate = start;
    if (end) dates.endDate = end;
    startNavigation();
    router.push(dashboardOverviewHref(dates), { scroll: false });
  }

  return <div className={styles.dateFilter} role="group" aria-label="Kỳ báo cáo">
    <label>Kỳ báo cáo
      <select value={defaultPeriod} onChange={(event) => {
        const period = event.target.value;
        if (period === "custom") setPeriod(period, defaultStartDate, defaultEndDate);
        else setPeriod(period);
      }}>
        <option value="today">Hôm nay</option>
        <option value="week">Tuần (T2–CN)</option>
        <option value="month">Tháng</option>
        <option value="custom">Tùy chọn</option>
      </select>
    </label>
    <label>Từ ngày
      <input key={defaultStartDate} type="date" defaultValue={defaultStartDate} onChange={(event) => {
        const value = event.target.value;
        if (value && event.target.validity.valid) setPeriod("custom", value, defaultEndDate < value ? value : defaultEndDate);
      }} />
    </label>
    <label>Đến ngày
      <input key={defaultEndDate} type="date" defaultValue={defaultEndDate} onChange={(event) => {
        const value = event.target.value;
        if (value && event.target.validity.valid) setPeriod("custom", defaultStartDate > value ? value : defaultStartDate, value);
      }} />
    </label>
  </div>;
}
