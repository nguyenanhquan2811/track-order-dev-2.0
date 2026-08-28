"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Ứng dụng gặp lỗi nghiêm trọng:", error);
  }, [error]);

  return (
    <html lang="vi">
      <body>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "24px", fontFamily: "system-ui, sans-serif" }}>
          <section style={{ width: "min(100%, 480px)", padding: "32px", border: "1px solid #e2e8f0", borderRadius: "12px", textAlign: "center" }}>
            <h1 style={{ margin: "0 0 12px", fontSize: "24px" }}>Ứng dụng tạm thời gặp sự cố</h1>
            <p style={{ margin: "0 0 24px", color: "var(--color-muted)", lineHeight: 1.6 }}>
              Chúng tôi chưa thể tải nội dung lúc này. Vui lòng thử lại; dữ liệu bạn đã lưu trước đó không bị ảnh hưởng.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ border: 0, borderRadius: "8px", padding: "10px 18px", background: "var(--color-primary)", color: "var(--color-surface)", fontWeight: 700, cursor: "pointer" }}
            >
              Thử lại
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
