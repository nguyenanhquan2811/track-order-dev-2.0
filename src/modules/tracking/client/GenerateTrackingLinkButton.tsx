"use client";

import { useState } from "react";
import { generateTrackingLinkCommand as generateTrackingLinkAction } from "@/modules/tracking/actions";
import { Copy, Check, Loader2 } from "lucide-react";

interface Props {
    orderCode: string;
}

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
            if (!result.success || !result.link) {
                setError(result.error || "Đã có lỗi xảy ra khi tạo link.");
                return;
            }
            const item = new ClipboardItem({
                'text/plain': new Blob([result.link], { type: 'text/plain' }),
            });
            await navigator.clipboard.write([item]);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setError("Không thể sao chép link. Vui lòng thử lại.");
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
                    top: '10%',
                    left: "50%",
                    marginTop: '4px',
                    transform: "translateX(-50%)",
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
    background: "var(--color-success)",
    color: "var(--color-surface)",
    border: "none",
    borderRadius: "0.5rem",
    padding: "0.75rem 1rem",
    cursor: "default",
    transition: "background 0.2s, color 0.2s",
    fontWeight: 500,
    fontSize: 'calc(0.5vw + 1.2vh)'
};
