"use client";

import { useState, type ReactNode } from "react";
import styles from "./page.module.css";

export default function DashboardViewSelector({ monitoring, overview }: {
  monitoring: ReactNode;
  overview: ReactNode;
}) {
  const [view, setView] = useState<"monitoring" | "overview">("monitoring");

  return <div className={styles.dashboardViews}>
    <div className={styles.viewSelector} role="group" aria-label="Chọn nội dung vận hành">
      <button type="button" aria-pressed={view === "monitoring"} onClick={() => setView("monitoring")}>
        Giám sát vận hành
      </button>
      <button type="button" aria-pressed={view === "overview"} onClick={() => setView("overview")}>
        Tổng quan vận hành
      </button>
    </div>
    <div hidden={view !== "monitoring"}>{monitoring}</div>
    <div hidden={view !== "overview"}>{overview}</div>
  </div>;
}
