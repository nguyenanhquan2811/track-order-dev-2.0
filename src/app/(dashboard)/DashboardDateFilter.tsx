"use client";

import { useRouter, useSearchParams } from "next/navigation";

interface DashboardDateFilterProps {
  defaultStartDate: string;
  defaultEndDate: string;
}

export default function DashboardDateFilter({ defaultStartDate, defaultEndDate }: DashboardDateFilterProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const handleStartChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newStart = e.target.value;
    const currentEnd = searchParams.get('endDate') || defaultEndDate;
    if (newStart) {
      router.push(`/?startDate=${newStart}&endDate=${currentEnd}`);
    } else {
      router.push(`/`);
    }
  };

  const handleEndChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newEnd = e.target.value;
    const currentStart = searchParams.get('startDate') || defaultStartDate;
    if (newEnd) {
      router.push(`/?startDate=${currentStart}&endDate=${newEnd}`);
    } else {
      router.push(`/`);
    }
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
      <div>
        <label style={{ fontSize: "0.9rem", fontWeight: "600", color: "var(--color-muted)" }}>Từ ngày:</label>
        <input
          type="date"
          name="startDate"
          defaultValue={defaultStartDate}
          onChange={handleStartChange}
          style={{
            padding: "0.5rem",
            borderRadius: "0.5rem",
            border: "1px solid var(--color-border)",
            background: "var(--color-bg)",
            color: "var(--color-text)",
            fontSize: "0.9rem",
            cursor: "pointer"
          }}
        />
      </div>

      <div>
        <label style={{ fontSize: "0.9rem", fontWeight: "600", color: "var(--color-muted)" }}>Đến ngày:</label>
        <input
          type="date"
          name="endDate"
          defaultValue={defaultEndDate}
          onChange={handleEndChange}
          style={{
            padding: "0.5rem",
            borderRadius: "0.5rem",
            border: "1px solid var(--color-border)",
            background: "var(--color-bg)",
            color: "var(--color-text)",
            fontSize: "0.9rem",
            cursor: "pointer"
          }}
        />
      </div>
    </div>
  );
}
