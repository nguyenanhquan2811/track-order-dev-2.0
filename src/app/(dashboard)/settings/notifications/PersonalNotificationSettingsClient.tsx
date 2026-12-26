"use client";

import { useMemo, useState, useTransition } from "react";
import { updateOwnNotificationPreferencesAction } from "@/modules/notifications/settings/actions";
import type { PersonalNotificationSettingsData } from "@/modules/notifications/settings/queries";
import Loading from "@/shared/components/Loading";
import styles from "./page.module.css";

interface PersonalNotificationSettingsClientProps {
    initialSettings: PersonalNotificationSettingsData;
}

const GROUP_LABELS = {
    order: "Đơn hàng",
    delivery: "Giao hàng",
    payment: "Thanh toán",
    complaint: "Khiếu nại",
} as const;

/**
 * Form preference cá nhân. Client chỉ gửi event đã hiển thị; server vẫn kiểm tra permission trước khi lưu.
 */
export function PersonalNotificationSettingsClient({ initialSettings }: PersonalNotificationSettingsClientProps) {
    const [isPending, startTransition] = useTransition();
    const [message, setMessage] = useState("");
    const [isError, setIsError] = useState(false);

    // 1. Tạo state bật/tắt theo eventCode; không mutate dữ liệu server props.
    const initialPreferenceState = useMemo(() => Object.fromEntries(
        initialSettings.events.map((event) => [event.code, event.enabled]),
    ) as Record<string, boolean>, [initialSettings]);
    const [preferences, setPreferences] = useState(initialPreferenceState);

    /** Đổi preference của một event trong state cục bộ trước khi user bấm lưu. */
    function toggleEvent(eventCode: string) {
        setPreferences((current) => ({ ...current, [eventCode]: !current[eventCode] }));
        setMessage("Chưa lưu");
        setIsError(true);
    }

    /** Lưu tất cả preference hiển thị của actor hiện tại. */
    function handleSave() {
        setMessage("");
        setIsError(false);

        startTransition(async () => {
            // 1. Chuyển state map thành payload đơn giản cho server action.
            const result = await updateOwnNotificationPreferencesAction({
                preferences: initialSettings.events.map((event) => ({
                    eventCode: event.code,
                    enabled: preferences[event.code],
                })),
            });

            // 2. Hiển thị trạng thái lưu ngay tại thanh action.
            if (!result.success) {
                setIsError(true);
                setMessage(result.error ?? "Không thể lưu lựa chọn.");
                return;
            }

            setMessage("Đã lưu lựa chọn thông báo của bạn.");
        });
    }

    if (initialSettings.events.length === 0) {
        return <div className={styles.emptyState}>Vai trò hiện tại chưa được nhận loại thông báo nào.</div>;
    }

    return (
        <div className={styles.settingsPanel}>
            {(["order", "delivery", "payment", "complaint"] as const).map((group) => {
                const groupEvents = initialSettings.events.filter((event) => event.group === group);
                if (groupEvents.length === 0) return null;

                return (
                    <section key={group} className={styles.groupCard}>
                        <h2 className={styles.groupTitle}>{GROUP_LABELS[group]}</h2>
                        <div className={styles.eventList}>
                            {groupEvents.map((event) => (
                                <article key={event.code} className={styles.eventRow}>
                                    <div className={styles.eventContent}>
                                        <h3 className={styles.eventTitle}>{event.label}</h3>
                                        <p className={styles.eventDescription}>{event.description}</p>
                                    </div>

                                    <label className={styles.iosSwitchContainer}>
                                        <span className={styles.iosSwitch}>
                                            <input type="checkbox" checked={preferences[event.code]} onChange={() => toggleEvent(event.code)} />
                                            <span className={styles.slider} />
                                        </span>
                                    </label>
                                </article>
                            ))}
                        </div>
                    </section>
                );
            })}

            <div className={styles.saveBar}>
                <button type="button" className={styles.saveButton} onClick={handleSave} disabled={isPending}>
                    {isPending ? <Loading variant="inline" size="sm" label="Đang lưu..." /> : "Lưu"}
                </button>
                {message && <p className={isError ? styles.errorMessage : styles.successMessage}>{message}</p>}
            </div>
        </div>
    );
}
