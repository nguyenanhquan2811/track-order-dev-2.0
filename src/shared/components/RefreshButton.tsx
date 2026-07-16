"use client";

import { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import styles from "./RefreshButton.module.css";
import { Loader2, RefreshCw } from "lucide-react";
import Loading from "./Loading";

interface RefreshButtonProps {
  url?: string;
  className?: string;
  label?: string;
}

export function RefreshButton({
  url,
  className,
  label = "Làm mới trang",
}: RefreshButtonProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const pathname = usePathname();
  const isDirtyRef = useRef(false);

  const [showConfirm, setShowConfirm] = useState(false);

  // reset dirty state khi chuyển pathname
  useEffect(() => {
    // Reset dirty state on navigation
    isDirtyRef.current = false;
  }, [pathname]);

  // 1. thực hiện load lại trang khi không có dữ liệu chưa lưu
  const executeRefresh = () => {
    setIsRefreshing(true);
    if (url) {
      window.location.href = url;
    } else {
      window.location.reload();
    }
  };

  // 2. thực hiện load lại trang khi có dữ liệu chưa lưu
  const handleRefresh = () => {
    // nếu có dữ liệu chưa lưu
    if (isDirtyRef.current) {
      // hiện confirm
      setShowConfirm(true);
      return;
    }
    // nếu không có dữ liệu chưa lưu
    executeRefresh();
  };

  // 3. thực hiện load lại trang khi người dùng đóng tab hoặc chuyển tab
  useEffect(() => {
    // Theo dõi sự kiện nhập liệu
    const handleInput = (e: Event) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT"
      ) {
        const input = target as HTMLInputElement;
        // Bỏ qua các input tìm kiếm, ẩn hoặc readOnly
        if (
          input.type !== "search" &&
          input.type !== "hidden" &&
          !input.readOnly
        ) {
          isDirtyRef.current = true;
        }
      }
    };

    // thực hiện load lại trang khi người dùng submit form
    // const handleSubmit = () => {
    //   // check đã save dữ liệu chưa, nếu rồi thì reset cờ
    //   if (isDirtyRef.current) {
    //     isDirtyRef.current = false;
    //   }
    // };

    // Theo dõi sự kiện nhập liệu
    document.addEventListener("input", handleInput, true);
    document.addEventListener("change", handleInput, true);
    // document.addEventListener("submit", handleSubmit, true);

    // thực hiện load lại trang khi người dùng đóng tab hoặc chuyển tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        // Nếu không có dữ liệu chưa lưu
        if (!isDirtyRef.current) {
          executeRefresh();
        }
      }
    };

    // 7. thực hiện load lại trang khi người dùng đóng tab hoặc chuyển tab
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // 8. Cleanup event listeners khi component unmount
    return () => {
      document.removeEventListener("input", handleInput, true);
      document.removeEventListener("change", handleInput, true);
      // document.removeEventListener("submit", handleSubmit, true);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [url]);

  return (
    <>
      <button
        type="button"
        className={`${styles.button} ${className || ""}`.trim()}
        onClick={handleRefresh}
        disabled={isRefreshing}
      >
        {isRefreshing ? <Loading /> : <RefreshCw size={24} />}
      </button>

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
            <h3 style={{ marginTop: 0, color: "#333", fontSize: "1.1rem" }}>
              Cảnh báo
            </h3>
            <p style={{ color: "#666", fontSize: "0.95rem", lineHeight: 1.5 }}>
              Trang này có thông tin đang nhập dở dang chưa lưu. Bạn có chắc chắn
              muốn làm mới trang và mất dữ liệu?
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
                  border: "1px solid #ccc",
                  backgroundColor: "white",
                  cursor: "pointer",
                  fontWeight: 500,
                  color: "#333"
                }}
              >
                Hủy
              </button>
              <button
                onClick={() => {
                  setShowConfirm(false);
                  executeRefresh();
                }}
                style={{
                  padding: "8px 16px",
                  borderRadius: "6px",
                  border: "none",
                  backgroundColor: "#ef4444",
                  color: "white",
                  cursor: "pointer",
                  fontWeight: 500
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
