"use client";

import { useState } from "react";
import { generateTrackingLinkAction } from "@/app/(dashboard)/generateLinkTracking/actions";
import { Copy, Check, Loader2 } from "lucide-react";

type Props = {
    orderCode: string;
};

export default function GenerateTrackingLinkButton({ orderCode }: Props) {
    const [loading, setLoading] = useState(false);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function handleGenerateAndCopy() {
        if (loading) return;
        setLoading(true);
        setError(null);

        try {
            const result = await generateTrackingLinkAction(orderCode);
            if (result.success && result.token) {
                const link = `${window.location.origin}/track/${encodeURIComponent(result.token)}`;
                // Copy to clipboard
                try {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                } catch (err) {
                    // Fallback for iOS/older browsers
                    try {
                        const input = document.createElement('input');
                        input.value = link;
                        document.body.appendChild(input);
                        input.select();
                        input.setSelectionRange(0, 99999); // iOS requires this
                        document.execCommand("copy");
                        document.body.removeChild(input);
                        
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                    } catch (fallbackErr) {
                        setError("Không thể copy tự động, vui lòng thử lại.");
                        setTimeout(() => setError(null), 3000);
                    }
                }
            } else {
                setError(result.error || "Đã có lỗi xảy ra.");
                setTimeout(() => setError(null), 3000);
            }
        } catch {
            setError("Đã có lỗi xảy ra khi tạo link.");
            setTimeout(() => setError(null), 3000);
        } finally {
            setLoading(false);
        }
    }

    return (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
            <button
                onClick={handleGenerateAndCopy}
                disabled={loading}
                style={copied ? buttonCopiedStyle : buttonStyle}
            >
                {loading ? (
                    <>
                        <Loader2 size={16} className="animate-spin" style={{ animation: "spin 1s linear infinite" }} />
                        <span>Đang tạo...</span>
                    </>
                ) : copied ? (
                    <>
                        <Check size={16} />
                        <span>Đã copy link</span>
                    </>
                ) : (
                    <>
                        <Copy size={16} />
                        <span>Lấy link tra cứu</span>
                    </>
                )}
            </button>
            {error && (
                <span style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    marginTop: '4px',
                    color: 'var(--color-danger, red)',
                    fontSize: '0.75rem',
                    whiteSpace: 'nowrap'
                }}>
                    {error}
                </span>
            )}
            <style jsx>{`
                @keyframes spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
            `}</style>
        </div>
    );
}

const buttonStyle: React.CSSProperties = {
    display: 'flex',
    gap: "1px",
    alignItems: 'center',
    background: "var(--color-primary)",
    color: "var(--color-surface)",

    padding: "0.75rem 0.1rem",
    border: "none",
    borderRadius: "0.4rem",
    cursor: "pointer",
    transition: "background 0.2s, color 0.2s",
    fontSize: "calc(0.5vw + 1.2vh)",
};

const buttonCopiedStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    background: "var(--color-success)", // emerald-500
    color: "var(--color-surface)",
    border: "none",
    borderRadius: "0.5rem",
    padding: "0.75rem 1rem",
    cursor: "default",
    transition: "background 0.2s, color 0.2s",
    fontWeight: 500,
    fontSize: 'calc(0.5vw + 1.2vh)'
};
