"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Calendar } from "lucide-react";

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
    <div
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "0.5rem",
        backgroundColor: "var(--color-bg)",
        padding: "0.4rem 0.65rem",
        borderRadius: "var(--radius-md)",
        border: "1px solid var(--color-border)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
        <Calendar size={16} color="var(--color-primary)" style={{ flexShrink: 0 }} />
        <label
          style={{
            fontSize: "0.825rem",
            fontWeight: "600",
            color: "var(--color-muted)",
            whiteSpace: "nowrap",
          }}
        >
          Từ:
        </label>
        <input
          type="date"
          name="startDate"
          defaultValue={defaultStartDate}
          onChange={handleStartChange}
          style={{
            padding: "0.35rem 0.5rem",
            borderRadius: "var(--radius-sm)",
            border: "1px solid var(--color-border)",
            backgroundColor: "var(--color-surface)",
            color: "var(--color-text)",
            fontSize: "0.85rem",
            cursor: "pointer",
            outline: "none",
            WebkitAppearance: "none",
            minHeight: "32px",
            lineHeight: "1.2",
            fontFamily: "inherit",
          }}
        />
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
        <label
          style={{
            fontSize: "0.825rem",
            fontWeight: "600",
            color: "var(--color-muted)",
            whiteSpace: "nowrap",
          }}
        >
          Đến:
        </label>
        <input
          type="date"
          name="endDate"
          defaultValue={defaultEndDate}
          onChange={handleEndChange}
          style={{
            padding: "0.35rem 0.5rem",
            borderRadius: "var(--radius-sm)",
            border: "1px solid var(--color-border)",
            backgroundColor: "var(--color-surface)",
            color: "var(--color-text)",
            fontSize: "0.85rem",
            cursor: "pointer",
            outline: "none",
            WebkitAppearance: "none",
            minHeight: "32px",
            lineHeight: "1.2",
            fontFamily: "inherit",
          }}
        />
      </div>
    </div>
  );
}
