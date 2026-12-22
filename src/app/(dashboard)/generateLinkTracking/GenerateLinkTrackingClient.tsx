"use client";

import { useState } from "react";
import {
    generateTrackingLinkCommand as generateTrackingLinkAction,
    revokeTrackingLinksCommand,
} from "@/modules/tracking/actions";
import { Clock, Link2 } from "lucide-react";
import styles from "./page.module.css";
import { EXPIRY_DAYS } from "./constants";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { useLoadingScope } from "@/shared/context/LoadingContext";

export default function GenerateLinkTrackingClient() {
    const [orderCode, setOrderCode] = useState("");
    const [link, setLink] = useState("");
    const [expiresAt, setExpiresAt] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [loading, setLoading] = useState(false);
    useLoadingScope(loading, "Đang xử lý link tra cứu…");
    const [copied, setCopied] = useState(false);
    const [showRevokeConfirm, setShowRevokeConfirm] = useState(false);

    async function handleGenerate() {
        setFeedback(null);
        setLink("");
        setExpiresAt(null);
        setCopied(false);

        if (!orderCode.trim()) {
            setFeedback({ type: "error", text: "Vui lòng nhập mã đơn hàng." });
            return;
        }
        const formattedOrderCode = orderCode.trim().toUpperCase().startsWith('BH') ? orderCode.trim().toUpperCase() : 'BH' + orderCode.trim().toUpperCase();

        setLoading(true);
        try {
            const result = await generateTrackingLinkAction(formattedOrderCode);
            if (result.success && result.link) {
                setLink(result.link);
                setExpiresAt(result.expiresAt ?? null);
            } else {
                setFeedback({ type: "error", text: result.error || "Không thể tạo link. Vui lòng thử lại." });
            }
        } catch {
            setFeedback({ type: "error", text: "Không thể tạo link. Vui lòng thử lại." });
        } finally {
            setLoading(false);
        }
    }

    async function handleCopy() {
        if (!link) return;
        try {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // fallback
            const input = document.querySelector(
                `.${styles.linkInput}`
            ) as HTMLInputElement;
            if (input) {
                input.select();
                input.setSelectionRange(0, 99999); // For iOS
                document.execCommand("copy");
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
            }
        }
    }

    function handleRevokeClick() {
        const formattedOrderCode = orderCode.trim().toUpperCase().startsWith('BH')
            ? orderCode.trim().toUpperCase()
            : 'BH' + orderCode.trim().toUpperCase();
        if (!formattedOrderCode) return;
        setShowRevokeConfirm(true);
    }

    async function handleConfirmRevoke() {
        const formattedOrderCode = orderCode.trim().toUpperCase().startsWith('BH')
            ? orderCode.trim().toUpperCase()
            : 'BH' + orderCode.trim().toUpperCase();
        if (!formattedOrderCode) return;
        setLoading(true);
        setFeedback(null);
        try {
            const result = await revokeTrackingLinksCommand(formattedOrderCode);
            if (result.success) {
                setLink("");
                setExpiresAt(null);
                setFeedback({ type: "success", text: `Đã thu hồi ${result.revoked} link.` });
                setShowRevokeConfirm(false);
            } else {
                setFeedback({ type: "error", text: result.error });
                setShowRevokeConfirm(false);
            }
        } catch {
            setFeedback({ type: "error", text: "Không thể thu hồi link. Vui lòng thử lại." });
            setShowRevokeConfirm(false);
        } finally {
            setLoading(false);
        }
    }

    /** Format ngày hết hạn */
    function formatExpiry(iso: string): string {
        const d = new Date(iso);
        return d.toLocaleDateString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
    }

    return (
        <section className={styles.page}>
            {/* Header */}
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <Link2 size={24} className={styles.titleIcon} />
                        Tạo link tra cứu đơn hàng
                    </h1>
                    <p className={styles.description}>
                        Nhập mã đơn hàng để tạo link tra cứu công khai. Link được mã hoá và
                        tự huỷ {EXPIRY_DAYS} ngày sau khi đơn giao thành công.
                    </p>
                </div>
            </div>

            {/* Form */}
            <div className={styles.formCard}>
                <div className={styles.formGroup}>
                    <div className={styles.inputWrapper}>
                        <label className={styles.label} htmlFor="orderCodeInput">
                            Mã đơn hàng
                        </label>
                        <input
                            id="orderCodeInput"
                            className={styles.input}
                            type="text"
                            placeholder="VD: BH76486"
                            value={orderCode}
                            onChange={(e) => setOrderCode(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") handleGenerate();
                            }}
                        />
                    </div>
                    <button
                        className={styles.btnGenerate}
                        onClick={handleGenerate}
                        disabled={loading}
                    >
                        {loading ? "Đang tạo..." : "Tạo link tra cứu"}
                    </button>
                    <button
                        className={styles.btnGenerate}
                        onClick={handleRevokeClick}
                        disabled={loading || !orderCode.trim()}
                        type="button"
                    >
                        Thu hồi link cũ
                    </button>
                </div>

                {feedback && (
                    <p
                        className={feedback.type === "success" ? styles.successMsg : styles.errorMsg}
                        role={feedback.type === "error" ? "alert" : "status"}
                    >
                        {feedback.text}
                    </p>
                )}
            </div>

            {/* Result */}
            {link && (
                <div className={styles.resultCard}>
                    <p className={styles.resultLabel}>Link tra cứu đã tạo</p>
                    <div className={styles.linkRow}>
                        <input
                            className={styles.linkInput}
                            value={link}
                            readOnly
                            onClick={(e) => (e.target as HTMLInputElement).select()}
                        />
                        <button className={styles.btnCopy} onClick={handleCopy}>
                            {copied ? "✓ Đã sao chép" : "Sao chép"}
                        </button>
                    </div>

                    {/* Hạn truy cập */}
                    <div className={styles.expiryInfo}>
                        <Clock className={styles.expiryIcon} />
                        {expiresAt ? (
                            <span>
                                Hạn truy cập: <strong>{formatExpiry(expiresAt)}</strong>
                            </span>
                        ) : (
                            <span>
                                Hạn truy cập: <strong>{EXPIRY_DAYS} ngày sau khi giao thành công</strong>
                            </span>
                        )}
                    </div>
                </div>
            )}
            {showRevokeConfirm && (
                <ConfirmDialog
                    isOpen={showRevokeConfirm}
                    title="Thu hồi link theo dõi"
                    description={`Bạn có chắc chắn muốn thu hồi tất cả link đang hoạt động của đơn hàng ${orderCode.trim().toUpperCase().startsWith('BH') ? orderCode.trim().toUpperCase() : 'BH' + orderCode.trim().toUpperCase()} không?`}
                    variant="danger"
                    confirmText={loading ? "Đang thu hồi..." : "Thu hồi link"}
                    cancelText="Hủy"
                    isSubmitting={loading}
                    onConfirm={handleConfirmRevoke}
                    onCancel={() => setShowRevokeConfirm(false)}
                />
            )}
        </section>
    );
}
