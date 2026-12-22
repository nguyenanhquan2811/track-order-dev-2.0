"use client";

import { Clock, Plus, Scissors, Truck, X } from "lucide-react";
import type { ProductionTrack } from "@/modules/orders/domain/productionStateMachine";
import styles from "./create.module.css";

type Props = {
    enabled: boolean;
    cutOrderText: string;
    requestedSlaText: string;
    nextTrack: ProductionTrack | "";
    disabled: boolean;
    onToggle: (enabled: boolean) => void;
    onCutOrderTextChange: (value: string) => void;
    onRequestedSlaTextChange: (value: string) => void;
    onNextTrackChange: (value: ProductionTrack) => void;
};

export function CreateOrderCutOrderSection({
    enabled,
    cutOrderText,
    requestedSlaText,
    nextTrack,
    disabled,
    onToggle,
    onCutOrderTextChange,
    onRequestedSlaTextChange,
    onNextTrackChange,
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

    const noticeText = nextTrack === "CUTTING"
        ? "Hạn yêu cầu không thay thế hạn giao gốc. Đơn ở trạng thái Lệnh cắt và báo ngay cho Điều phối xác nhận Đang cắt."
        : nextTrack === "PULLING"
            ? "Hạn yêu cầu không thay thế hạn giao gốc. Đơn ở trạng thái Lệnh cắt và báo ngay cho Thu mua xác nhận Đang kéo."
            : "Hạn yêu cầu không thay thế hạn giao gốc. Chọn hướng xử lý để hệ thống gửi thông báo đúng bộ phận.";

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
                </div>

                <div className={styles.field}>
                    <span className={styles.label} id="nextTrackLabel">
                        Trạng thái tiếp theo <span className={styles.requiredMark}>*</span>
                    </span>
                    <div className={styles.trackToggleGroup} role="radiogroup" aria-labelledby="nextTrackLabel">
                        <button
                            type="button"
                            role="radio"
                            aria-checked={nextTrack === "CUTTING"}
                            disabled={disabled}
                            onClick={() => onNextTrackChange("CUTTING")}
                            className={`${styles.trackOptionBtn} ${nextTrack === "CUTTING" ? styles.trackOptionActive : ""}`}
                        >
                            <Scissors size={15} aria-hidden="true" />
                            <span>
                                <strong>Đang cắt</strong>
                                <small>Báo Điều phối</small>
                            </span>
                        </button>
                        <button
                            type="button"
                            role="radio"
                            aria-checked={nextTrack === "PULLING"}
                            disabled={disabled}
                            onClick={() => onNextTrackChange("PULLING")}
                            className={`${styles.trackOptionBtn} ${nextTrack === "PULLING" ? styles.trackOptionActive : ""}`}
                        >
                            <Truck size={15} aria-hidden="true" />
                            <span>
                                <strong>Đang kéo</strong>
                                <small>Báo Thu mua</small>
                            </span>
                        </button>
                    </div>
                    <span className={styles.cutOrderNotice}>
                        <Clock size={13} strokeWidth={2} aria-hidden="true" />
                        <span>{noticeText}</span>
                    </span>
                </div>
            </div>
        </div>
    );
}
