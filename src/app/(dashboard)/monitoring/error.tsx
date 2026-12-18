"use client";

export default function MonitoringError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main role="alert" style={{ display: "grid", minHeight: "40vh", placeContent: "center", gap: "0.75rem", padding: "1rem", textAlign: "center" }}>
      <h1>Không tải được dữ liệu giám sát</h1>
      <p>Không có dữ liệu mới nào được suy đoán. Hãy thử đọc lại trong quyền hiện tại.</p>
      <button type="button" onClick={reset} style={{ minHeight: 42, justifySelf: "center" }}>Thử tải lại</button>
    </main>
  );
}
