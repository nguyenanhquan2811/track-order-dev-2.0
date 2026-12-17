"use client";

import { useState } from "react";
import { generateTrackingLinkCommand as generateTrackingLinkAction } from "@/modules/tracking/actions";
import { Copy, Check, Loader2 } from "lucide-react";
import { ActionFeedback } from "@/shared/components/ActionFeedback";
import { useFeedback } from "@/shared/hooks/useFeedback";
import {
    TrackingLinkGenerationError,
    writeTrackingLinkToClipboard,
} from "./writeTrackingLinkToClipboard";

interface Props {
    orderCode: string;
    className?: string;
}

export default function GenerateTrackingLinkButton({ orderCode, className }: Props) {
    const [loading, setLoading] = useState(false);
    const [copied, setCopied] = useState(false);
    const { feedback, setError, clearFeedback } = useFeedback();

    async function handleGenerateAndCopy() {
        if (loading) return;

        setLoading(true);
        clearFeedback();

        try {
            await writeTrackingLinkToClipboard(
                () => generateTrackingLinkAction(orderCode),
            );
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch (caughtError) {
            setError(
                caughtError instanceof TrackingLinkGenerationError
                    ? caughtError.message
                    : "Không thể sao chép link. Vui lòng thử lại.",
            );
        } finally {
            setLoading(false);
        }
    }


    return (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
            <button
                type="button"
                onClick={handleGenerateAndCopy}
                disabled={loading}
                className={className}
                style={className ? undefined : (copied ? buttonCopiedStyle : buttonStyle)}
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

            <ActionFeedback value={feedback} onClose={clearFeedback} />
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
