"use client";

import { useMemo, useState, useTransition } from "react";
import { updateNotificationRulesAction } from "@/modules/notifications/settings/actions";
import type { NotificationManagementSettingsData } from "@/modules/notifications/settings/queries";
import { PermissionMultiSelect } from "./PermissionMultiSelect";
import Loading from "@/shared/components/Loading";
import styles from "./page.module.css";

interface NotificationSettingsClientProps {
    initialSettings: NotificationManagementSettingsData;
}

interface EditableRuleState {
    id: number;
    permissionIds: number[];
    enabled: boolean;
}

const GROUP_LABELS = {
    order: "Đơn hàng",
    delivery: "Giao hàng",
    payment: "Thanh toán",
    complaint: "Khiếu nại",
} as const;

/**
 * Form quản trị policy notification. Mỗi event nằm trong card domain và có một tập permission OR.
 */
export function NotificationSettingsClient({ initialSettings }: NotificationSettingsClientProps) {
    const [isPending, startTransition] = useTransition();
    const [message, setMessage] = useState("");
    const [isError, setIsError] = useState(false);

    // 1. Chuẩn bị state phẳng theo rule ID để không mutate server props.
    const initialRuleState = useMemo(() => Object.fromEntries(
        initialSettings.events.flatMap((event) => event.rule
            ? [[event.rule.id, {
                id: event.rule.id,
                permissionIds: event.rule.permissionIds,
                enabled: event.rule.enabled,
            }]]
            : []),
    ) as Record<number, EditableRuleState>, [initialSettings]);
    const [rules, setRules] = useState(initialRuleState);

    /** Cập nhật một rule cụ thể trong local state. */
    function updateRule(ruleId: number, patch: Partial<EditableRuleState>) {
        setRules((current) => ({ ...current, [ruleId]: { ...current[ruleId], ...patch } }));
        setMessage("Chưa lưu");
        setIsError(true);
    }

    /** Bật/tắt policy duy nhất của một event trong local state. */
    function setEventEnabled(ruleId: number, enabled: boolean) {
        updateRule(ruleId, { enabled });
    }

    /** Gửi toàn bộ policy hiện có để server validate và replace atomically. */
    function handleSave() {
        setMessage("");
        setIsError(false);
        startTransition(async () => {
            // 1. Chuyển state map thành payload đơn giản cho server action.
            const result = await updateNotificationRulesAction({ rules: Object.values(rules) });

            // 2. Hiển thị kết quả lưu tại footer cố định.
            if (!result.success) {
                setIsError(true);
                setMessage(result.error ?? "Không thể lưu cài đặt.");
                return;
            }
            setMessage("Đã lưu cài đặt thông báo.");
        });
    }

    return (
        <div className={styles.settingsPanel}>
            {(["order", "delivery", "payment", "complaint"] as const).map((group) => {
                const groupEvents = initialSettings.events.filter((event) => event.group === group);
                return (
                    <section key={group} className={styles.groupCard}>
                        <h2 className={styles.groupTitle}>{GROUP_LABELS[group]}</h2>
                        <div className={styles.eventList}>
                            {groupEvents.map((event) => {
                                const rule = event.rule;

                                if (!rule) {
                                    return (
                                        <article key={event.code} className={styles.eventRow}>
                                            <div className={styles.eventContent}>
                                                <h3 className={styles.eventTitle}>{event.label}</h3>
                                                <p className={styles.eventDescription}>{event.description}</p>
                                                <p className={styles.missingRule}>Sự kiện này chưa có luật để cấu hình.</p>
                                            </div>
                                        </article>
                                    );
                                }

                                const currentRule = rules[rule.id];
                                return (
                                    <article key={event.code} className={styles.eventRow}>
                                        <div className={styles.eventContent}>
                                            <h3 className={styles.eventTitle}>{event.label}</h3>
                                            <p className={styles.eventDescription}>{event.description}</p>
                                            <div className={styles.eventPolicy}>
                                                <PermissionMultiSelect
                                                    permissions={initialSettings.permissions}
                                                    selectedPermissionIds={currentRule.permissionIds}
                                                    onChange={(permissionIds) => updateRule(rule.id, { permissionIds })}
                                                />
                                            </div>
                                        </div>
                                        <label className={styles.iosSwitchContainer}>
                                            <span className={styles.iosSwitch}>
                                                <input type="checkbox" checked={currentRule.enabled} onChange={(input) => setEventEnabled(rule.id, input.target.checked)} />
                                                <span className={styles.slider} />
                                            </span>
                                        </label>
                                    </article>
                                );
                            })}
                        </div>
                    </section>
                );
            })}

            {/* save button */}
            <div className={styles.saveBar}>
                <button type="button" className={styles.saveButton} onClick={handleSave} disabled={isPending}>
                    {isPending ? <Loading variant="inline" size="sm" label="Đang lưu..." /> : "Lưu cấu hình"}
                </button>
                {message && <p className={isError ? styles.errorMessage : styles.successMessage}>{message}</p>}
            </div>
        </div>
    );
}
