"use client";

import { useState } from "react";
import {
    generateTrackingLinkCommand as generateTrackingLinkAction,
    revokeTrackingLinksCommand,
} from "@/modules/tracking/actions";
import { Clock } from "lucide-react";
import styles from "./page.module.css";
import { EXPIRY_DAYS } from "./constants";

export default function GenerateLinkTrackingPage() {
    const [orderCode, setOrderCode] = useState("");
    const [link, setLink] = useState("");
    const [expiresAt, setExpiresAt] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [copied, setCopied] = useState(false);

    async function handleGenerate() {
        setError("");
        setLink("");
        setExpiresAt(null);
        setCopied(false);

        const formattedOrderCode = orderCode.trim().toUpperCase().startsWith('BH') ? orderCode.trim().toUpperCase() : 'BH' + orderCode.trim().toUpperCase();

        if (!formattedOrderCode.trim()) {
            setError("Vui lòng nhập mã đơn hàng.");
            return;
        }

        setLoading(true);
        try {
            const result = await generateTrackingLinkAction(formattedOrderCode);
            if (result.success && result.link) {
                setLink(result.link);
                setExpiresAt(result.expiresAt ?? null);
            } else {
                setError(result.error || "Đã có lỗi xảy ra.");
            }
        } catch {
            setError("Đã có lỗi xảy ra khi tạo link.");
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

    async function handleRevoke() {
        const formattedOrderCode = orderCode.trim().toUpperCase().startsWith('BH')
            ? orderCode.trim().toUpperCase()
            : 'BH' + orderCode.trim().toUpperCase();
        if (!formattedOrderCode || !window.confirm(`Thu hồi tất cả link đang hoạt động của ${formattedOrderCode}?`)) return;
        setLoading(true);
        setError("");
        try {
            const result = await revokeTrackingLinksCommand(formattedOrderCode);
            setLink("");
            setExpiresAt(null);
            setError(`Đã thu hồi ${result.revoked} link.`);
        } catch (error) {
            setError(error instanceof Error ? error.message : "Không thể thu hồi link.");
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
            <div className={styles.hero}>
                <p className={styles.eyebrow}>Tracking</p>
                <h2 className={styles.title}>Tạo link tra cứu đơn hàng</h2>
                <p className={styles.description}>
                    Nhập mã đơn hàng để tạo link tra cứu công khai. Link được mã hoá và
                    tự huỷ {EXPIRY_DAYS} ngày sau khi đơn giao thành công.
                </p>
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
                        onClick={handleRevoke}
                        disabled={loading || !orderCode.trim()}
                        type="button"
                    >
                        Thu hồi link cũ
                    </button>
                </div>

                {/* Error */}
                {error && <p className={styles.errorMsg}>{error}</p>}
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
                            {copied ? "✓ Đã copy" : "Copy"}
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
        </section>
    );
}
