"use client";

import { Clock, Plus, Scissors, X } from "lucide-react";
import styles from "./create.module.css";

type Props = {
    enabled: boolean;
    cutOrderText: string;
    requestedSlaText: string;
    disabled: boolean;
    onToggle: (enabled: boolean) => void;
    onCutOrderTextChange: (value: string) => void;
    onRequestedSlaTextChange: (value: string) => void;
};

export function CreateOrderCutOrderSection({
    enabled,
    cutOrderText,
    requestedSlaText,
    disabled,
    onToggle,
    onCutOrderTextChange,
    onRequestedSlaTextChange,
}: Props) {
    if (!enabled) {
        return (
            <button
                type="button"
                className={styles.cutOrderTrigger}
                onClick={() => onToggle(true)}
                disabled={disabled}
                aria-expanded={false}
                aria-controls="cutOrderPanel"
            >
                <span className={styles.cutOrderTriggerLeft}>
                    <Scissors size={15} strokeWidth={2} aria-hidden="true" />
                    <span>Tạo kèm lệnh cắt</span>
                </span>
                <span className={styles.cutOrderTriggerRight}>
                    <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
                    <span>Thêm</span>
                </span>
            </button>
        );
    }

    return (
        <div id="cutOrderPanel" className={`${styles.cutOrderCard} ${disabled ? styles.cutOrderCardDisabled : ""}`}>
            <div className={styles.cutOrderHeader}>
                <span className={styles.cutOrderHeaderLabel}>
                    <Scissors size={15} strokeWidth={2} aria-hidden="true" />
                    <span>Lệnh cắt</span>
                </span>
                <button
                    type="button"
                    className={styles.cutOrderRemoveBtn}
                    onClick={() => onToggle(false)}
                    disabled={disabled}
                    aria-expanded={true}
                    aria-controls="cutOrderPanel"
                >
                    <X size={14} strokeWidth={2} aria-hidden="true" />
                    <span>Bỏ</span>
                </button>
            </div>

            <div className={styles.cutOrderBody}>
                <div className={styles.field}>
                    <label className={styles.label} htmlFor="cutOrderText">
                        Mã / quy cách / số lượng / đơn vị <span className={styles.requiredMark}>*</span>
                    </label>
                    <textarea
                        id="cutOrderText"
                        value={cutOrderText}
                        onChange={(e) => onCutOrderTextChange(e.target.value)}
                        placeholder="Nhập chi tiết quy cách, số lượng và đơn vị cần cắt..."
                        className={`${styles.textarea} ${styles.cutOrderInput}`}
                        maxLength={10_000}
                        rows={4}
                        required
                        disabled={disabled}
                    />
                </div>

                <div className={styles.field}>
                    <label className={styles.label} htmlFor="requestedSlaText">
                        Yêu cầu hạn SLA <span className={styles.requiredMark}>*</span>
                    </label>
                    <input
                        id="requestedSlaText"
                        type="text"
                        value={requestedSlaText}
                        onChange={(e) => onRequestedSlaTextChange(e.target.value)}
                        placeholder="Ví dụ: Trước 8h sáng mai"
                        className={`${styles.input} ${styles.cutOrderInput}`}
                        maxLength={2_000}
                        required
                        disabled={disabled}
                    />
                    <span className={styles.cutOrderNotice}>
                        <Clock size={13} strokeWidth={2} aria-hidden="true" />
                        <span>Hạn yêu cầu không thay thế hạn giao gốc. Đơn sẽ báo ngay cho Thu mua.</span>
                    </span>
                </div>
            </div>
        </div>
    );
}
