"use client";

import { useRouter, useSearchParams } from "next/navigation";

interface DashboardDateFilterProps {
  defaultDate: string;
}

export default function DashboardDateFilter({ defaultDate }: DashboardDateFilterProps) {
  const router = useRouter();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newDate = e.target.value;
    if (newDate) {
      router.push(`/?date=${newDate}`);
    } else {
      router.push(`/`);
    }
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
      <label style={{ fontSize: "0.9rem", fontWeight: "600", color: "var(--color-muted)" }}>Xem ngày:</label>
      <input
        type="date"
        name="date"
        defaultValue={defaultDate}
        onChange={handleChange}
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
  );
}
