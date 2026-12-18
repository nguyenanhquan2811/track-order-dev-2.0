"use client";

import { useRouter, useSearchParams } from "next/navigation";
import type { DashboardPeriod } from "@/shared/utils/timezone";
import styles from "./dashboard-monitoring.module.css";

export default function DashboardDateFilter({ defaultStartDate, defaultEndDate, defaultPeriod }: {
  defaultStartDate: string; defaultEndDate: string; defaultPeriod: DashboardPeriod;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  function setPeriod(period: string, start?: string, end?: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("period", period);
    params.delete("startDate");
    params.delete("endDate");
    if (start) params.set("startDate", start);
    if (end) params.set("endDate", end);
    router.push(`/?${params}`, { scroll: false });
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
