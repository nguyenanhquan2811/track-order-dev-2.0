"use client"

import { useState } from "react";
import { Copy, Check } from "lucide-react";

export function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);

    const handleCopy = () => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <button
            onClick={handleCopy}
            style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                border: "none", // Bỏ viền của nút bấm
                borderRadius: "4px",
                backgroundColor: copied ? "var(--color-success)" : "var(--color-primary)", // Đổi màu nền rõ rệt
                color: "white",
                cursor: "pointer",
                fontWeight: "500"
            }}
        >
            {copied ? (
                <>
                    <Check size={16} strokeWidth={2} /> {/* Hiện icon tích v khi xong */}
                </>
            ) : (
                <>
                    <Copy size={16} strokeWidth={1.2} /> {/* Hiện icon copy viền siêu mảnh */}
                </>
            )}
        </button>
    );
}
