"use client";

import { useEffect } from "react";
import Link from "next/link";

interface ErrorProps {
    error: Error & { digest?: string };
    reset: () => void;
}

export default function DashboardError({ error, reset }: ErrorProps) {
    useEffect(() => {
        // Log lỗi ra console để debug
        console.error("Dashboard Error caught by Boundary:", error);
    }, [error]);

    const isForbidden = error.message === "FORBIDDEN";
    const isUnauthorized = error.message === "UNAUTHORIZED";

    return (
        <div style={containerStyle}>
            <div style={cardStyle}>
                <div style={iconContainerStyle}>
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={1.5}
                        stroke="currentColor"
                        style={iconStyle(isForbidden || isUnauthorized)}
                    >
                        {isForbidden || isUnauthorized ? (
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"
                            />
                        ) : (
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                            />
                        )}
                    </svg>
                </div>

                <h2 style={titleStyle}>
                    {isForbidden
                        ? "Từ chối truy cập (403)"
                        : isUnauthorized
                            ? "Chưa đăng nhập"
                            : "Đã xảy ra lỗi"}
                </h2>

                <p style={descriptionStyle}>
                    {isForbidden
                        ? "Tài khoản của bạn không được cấp quyền hoặc được gán để truy cập trang này. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết."
                        : isUnauthorized
                            ? "Phiên làm việc của bạn đã hết hạn hoặc bạn chưa đăng nhập. Vui lòng đăng nhập lại."
                            : "Hệ thống gặp sự cố ngoài ý muốn trong lúc tải trang này. Bạn có thể thử lại hoặc quay lại Dashboard chính."}
                </p>

                <div style={actionsStyle}>
                    {!isForbidden && !isUnauthorized && (
                        <button onClick={() => reset()} style={buttonPrimaryStyle}>
                            Thử lại
                        </button>
                    )}

                    {isUnauthorized ? (
                        <Link href="/login" style={buttonPrimaryStyle} prefetch={false}>
                            Đăng nhập ngay
                        </Link>
                    ) : (
                        <Link href="/" style={isForbidden ? buttonPrimaryStyle : buttonSecondaryStyle} prefetch={false}>
                            Về trang chủ
                        </Link>
                    )}
                </div>
            </div>
        </div>
    );
}

// Inline Styles dùng biến CSS có sẵn trong dự án (CS Modules/Variables)
const containerStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: "70vh",
    padding: "2rem",
};

const cardStyle: React.CSSProperties = {
    maxWidth: "480px",
    width: "100%",
    backgroundColor: "var(--color-surface, var(--color-surface))",
    border: "1px solid var(--color-border, #e2e8f0)",
    borderRadius: "0.75rem",
    padding: "2.5rem 2rem",
    textAlign: "center",
    boxShadow: "var(--shadow-1, 0 1px 3px rgba(0,0,0,0.1))",
};

const iconContainerStyle: React.CSSProperties = {
    display: "flex",
    justifyContent: "center",
    marginBottom: "1.25rem",
};

const iconStyle = (isWarning: boolean): React.CSSProperties => ({
    width: "4rem",
    height: "4rem",
    color: isWarning ? "#e53e3e" : "#dd6b20", // Red cho 403, Orange cho lỗi khác
});

const titleStyle: React.CSSProperties = {
    fontSize: "1.5rem",
    fontWeight: "700",
    color: "var(--color-text, #1a202c)",
    marginBottom: "0.75rem",
};

const descriptionStyle: React.CSSProperties = {
    fontSize: "0.95rem",
    color: "var(--color-text-muted, #718096)",
    lineHeight: "1.5",
    marginBottom: "2rem",
};

const actionsStyle: React.CSSProperties = {
    display: "flex",
    gap: "1rem",
    justifyContent: "center",
    flexWrap: "wrap",
};

const buttonPrimaryStyle: React.CSSProperties = {
    padding: "0.625rem 1.25rem",
    borderRadius: "0.375rem",
    backgroundColor: "var(--color-primary, #3182ce)",
    color: "var(--color-surface)",
    fontWeight: "600",
    fontSize: "0.95rem",
    border: "none",
    cursor: "pointer",
    textDecoration: "none",
    display: "inline-block",
};

const buttonSecondaryStyle: React.CSSProperties = {
    padding: "0.625rem 1.25rem",
    borderRadius: "0.375rem",
    backgroundColor: "transparent",
    color: "var(--color-text, #1a202c)",
    border: "1px solid var(--color-border, #e2e8f0)",
    fontWeight: "600",
    fontSize: "0.95rem",
    cursor: "pointer",
    textDecoration: "none",
    display: "inline-block",
};
