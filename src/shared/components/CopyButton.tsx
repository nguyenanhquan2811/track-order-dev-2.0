"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";

export interface CopyButtonProps {
    text: string;
    label?: string;
    copiedLabel?: string;
    className?: string;
    title?: string;
    ariaLabel?: string;
}

export function CopyButton({
    text,
    label,
    copiedLabel,
    className,
    title = "Sao chép",
    ariaLabel,
}: CopyButtonProps) {
    const [copied, setCopied] = useState(false);

    const handleCopy = async (e: React.MouseEvent) => {
        e.stopPropagation();
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            const textArea = document.createElement("textarea");
            textArea.value = text;
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand("copy");
            document.body.removeChild(textArea);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    return (
        <button
            type="button"
            onClick={handleCopy}
            className={className}
            title={title}
            aria-label={ariaLabel ?? title}
            style={className ? undefined : {
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "10px 12px",
                border: "none",
                borderRadius: "var(--radius-sm, 4px)",
                backgroundColor: copied ? "var(--color-status-delivered-text, #15803d)" : "var(--color-primary, #0369a1)",
                color: "white",
                cursor: "pointer",
                fontWeight: "500",
                fontSize: "0.85rem",
                transition: "background-color 0.15s ease",
            }}
        >
            {copied ? (
                <>
                    <Check size={16} strokeWidth={2} />
                    {copiedLabel && <span>{copiedLabel}</span>}
                </>
            ) : (
                <>
                    <Copy size={16} strokeWidth={1.5} />
                    {label && <span>{label}</span>}
                </>
            )}
        </button>
    );
}
