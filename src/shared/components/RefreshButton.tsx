"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { usePathname } from "next/navigation";
import styles from "./RefreshButton.module.css";
import { RefreshCw } from "lucide-react";
import Loading from "./Loading";
import { useDirtyFormsContext } from "@/shared/context/DirtyFormsContext";

// Khoảng thời gian tối thiểu giữa các lần auto-refresh khi quay lại tab (ms)
const MIN_VISIBILITY_INTERVAL = 5 * 60 * 1000; // 5 phút

interface RefreshButtonProps {
  label?: string;
  /**
   * Bật/tắt tính năng tự động refresh khi người dùng quay lại tab/app.
   */
  enableAutoRefreshOnVisible?: boolean;
  className?: string;
}

export function RefreshButton({
  label = "Làm mới trang",
  // Mặc định: false để tránh gọi server quá nhiều lần.
  enableAutoRefreshOnVisible = false,
  className,
}: RefreshButtonProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const pathname = usePathname();
  const dirtyForms = useDirtyFormsContext();
  const isDirtyRef = useRef(false);
  const lastRefreshRef = useRef<number | null>(null);

  const executeRefresh = useCallback(() => {
    setIsRefreshing(true);
    window.location.reload();
  }, []);

  // Reset dirty state khi người dùng điều hướng sang trang khác
  useEffect(() => {
    isDirtyRef.current = false;
    lastRefreshRef.current = Date.now();
  }, [pathname]);

  const coordinatedDirty = dirtyForms?.isAnyDirty;

  // Đánh dấu dirty khi người dùng nhập liệu vào form
  useEffect(() => {
    const handleInput = (e: Event) => {
      const target = e.target as HTMLInputElement;
      if (
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT") &&
        target.type !== "search" &&
        target.type !== "hidden" &&
        !target.readOnly
      ) {
        isDirtyRef.current = true;
      }
    };

    document.addEventListener("input", handleInput, true);
    document.addEventListener("change", handleInput, true);

    return () => {
      document.removeEventListener("input", handleInput, true);
      document.removeEventListener("change", handleInput, true);
    };
  }, []);

  // Auto-refresh khi quay lại tab/app — chỉ bật nếu enableAutoRefreshOnVisible = true
  // và có debounce MIN_VISIBILITY_INTERVAL để tránh gọi server liên tục
  useEffect(() => {
    if (!enableAutoRefreshOnVisible) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        const now = Date.now();
        const elapsed = lastRefreshRef.current === null ? 0 : now - lastRefreshRef.current;

        // Chỉ refresh nếu đã đủ thời gian tối thiểu và không có dữ liệu đang nhập dở
        if (!(coordinatedDirty ?? isDirtyRef.current) && elapsed > MIN_VISIBILITY_INTERVAL) {
          lastRefreshRef.current = now;
          executeRefresh();
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    // cleanup event listener when component unmount
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [coordinatedDirty, enableAutoRefreshOnVisible, executeRefresh]);

  // xử lý khi click refresh button
  const handleRefresh = () => {
    if (coordinatedDirty ?? isDirtyRef.current) {
      setShowConfirm(true);
      return;
    }
    lastRefreshRef.current = Date.now();
    executeRefresh();
  };

  return (
    <>
      {isRefreshing && <Loading />}
      <button
        type="button"
        className={className ? `${styles.button} ${className}` : styles.button}
        onClick={handleRefresh}
        disabled={isRefreshing}
        aria-label={label}
        title={label}
      >
        <RefreshCw size={20} className={isRefreshing ? styles.spinning : undefined} />
      </button>

      {/* hiển thị thông báo khi có dữ liệu đang nhập dở dang */}
      {showConfirm && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
          }}
        >
          <div
            style={{
              backgroundColor: "white",
              padding: "20px",
              borderRadius: "8px",
              maxWidth: "90%",
              width: "400px",
              boxShadow: "0 4px 6px rgba(0, 0, 0, 0.1)",
            }}
          >
            <h3 style={{ marginTop: 0, color: "var(--color-text)", fontSize: "1.1rem" }}>
              Cảnh báo
            </h3>
            <p style={{ color: "var(--color-muted)", fontSize: "0.95rem", lineHeight: 1.5 }}>
              Bạn có chắc chắn muốn làm mới trang?
            </p>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
                marginTop: "20px",
              }}
            >
              <button
                onClick={() => setShowConfirm(false)}
                style={{
                  padding: "8px 16px",
                  borderRadius: "6px",
                  border: "1px solid var(--color-border)",
                  backgroundColor: "white",
                  cursor: "pointer",
                  fontWeight: 500,
                  color: "var(--color-text)",
                }}
              >
                Hủy
              </button>
              <button
                onClick={() => {
                  setShowConfirm(false);
                  lastRefreshRef.current = Date.now();
                  executeRefresh();
                }}
                style={{
                  padding: "8px 16px",
                  borderRadius: "6px",
                  border: "none",
                  backgroundColor: "var(--color-danger)",
                  color: "white",
                  cursor: "pointer",
                  fontWeight: 500,
                }}
              >
                Làm mới
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
