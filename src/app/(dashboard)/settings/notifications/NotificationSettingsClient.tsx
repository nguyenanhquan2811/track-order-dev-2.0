"use client";

import { useMemo, useState, useTransition } from "react";
import { updateNotificationRulesAction } from "@/modules/notifications/settings/actions";
import type { NotificationSettingsData } from "@/modules/notifications/settings/queries";
import { PermissionSelect } from "./PermissionSelect";
import styles from "./page.module.css";

interface NotificationSettingsClientProps {
    initialSettings: NotificationSettingsData;
}

interface EditableRuleState {
    id: number;
    requiredPermissionId: number;
    enabled: boolean;
}

/**
 * Form chỉnh notification rules. UI chỉ cho đổi enabled và required permission.
 */
export function NotificationSettingsClient({
    initialSettings,
}: NotificationSettingsClientProps) {
    const [isPending, startTransition] = useTransition();
    const [message, setMessage] = useState("");
    const [isError, setIsError] = useState(false);

    // 1. Tạo state phẳng theo rule ID để update rõ ràng và tránh mutate props
    const initialRuleState = useMemo(() => Object.fromEntries(
        initialSettings.events.flatMap((event) => event.rules).map((rule) => [
            rule.id,
            {
                id: rule.id,
                requiredPermissionId: rule.requiredPermissionId,
                enabled: rule.enabled,
            },
        ]),
    ) as Record<number, EditableRuleState>, [initialSettings]);
    const [rules, setRules] = useState(initialRuleState);

    /**
     * Cập nhật một phần state của một rule cụ thể.
     */
    function updateRule(ruleId: number, patch: Partial<EditableRuleState>) {
        setRules((current) => ({
            ...current,
            [ruleId]: {
                ...current[ruleId],
                ...patch,
            },
        }));
    }

    /**
     * Gửi toàn bộ rule state để server validate và cập nhật atomically.
     */
    function handleSave() {
        setMessage("");
        setIsError(false);

        startTransition(async () => {
            // 1. Chuyển state map thành payload đơn giản cho server action
            const result = await updateNotificationRulesAction({
                rules: Object.values(rules),
            });

            // 2. Hiển thị kết quả ngay tại form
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
            {(["order", "delivery", "payment"] as const).map((group) => {
                const groupEvents = initialSettings.events.filter((event) => event.group === group);

                return (
                    // Group card
                    <div key={group} className={styles.group}>
                        <h2 className={styles.groupTitle}>{group}</h2>

                        <div className={styles.eventList}>
                            {groupEvents.map((event) => (
                                // Event card
                                <article key={event.code} className={styles.eventCard}>

                                    {/* Event header */}
                                    <div className={styles.eventHeader}>
                                        <div>
                                            <h3 className={styles.eventTitle}>{event.label}</h3>
                                            <p className={styles.eventDescription}>{event.description}</p>
                                            <code className={styles.eventCode}>{event.code}</code>
                                        </div>
                                    </div>

                                    {/* Rule list */}
                                    {event.rules.length === 0 ? (
                                        <p className={styles.noRule}>Event này chưa có audience rule.</p>
                                    ) : (
                                        <div className={styles.ruleList}>
                                            {event.rules.map((rule) => {
                                                const editableRule = rules[rule.id];

                                                return (
                                                    // Rule row
                                                    <div key={rule.id} className={styles.ruleRow}>

                                                        {/* Rule info */}
                                                        <div className={styles.ruleInfo}>
                                                            <div className={styles.audience}>
                                                                <span className={styles.fieldLabel}>Người nhận</span>
                                                                <strong>{rule.audienceLabel}</strong>
                                                                {rule.excludeActor && <small>Loại người thực hiện</small>}
                                                            </div>

                                                            <div className={styles.permissionField}>
                                                                <span className={styles.fieldLabel}>Quyền bắt buộc</span>
                                                                <PermissionSelect
                                                                    permissions={initialSettings.permissions}
                                                                    value={editableRule.requiredPermissionId}
                                                                    onChange={(permissionId) => updateRule(rule.id, {
                                                                        requiredPermissionId: permissionId,
                                                                    })}
                                                                />
                                                            </div>
                                                        </div>

                                                        {/* Enable switch */}
                                                        <label className={styles.iosSwitchContainer}>
                                                            <span className={styles.iosSwitch}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={editableRule.enabled}
                                                                    onChange={(event) => updateRule(rule.id, {
                                                                        enabled: event.target.checked,
                                                                    })}
                                                                />
                                                                <span className={styles.slider} />
                                                            </span>
                                                            {/* <span className={`${styles.switchStatus} ${editableRule.enabled ? styles.switchStatusActive : ""}`}>
                                                                {editableRule.enabled ? "Đang bật" : "Đang tắt"}
                                                            </span> */}
                                                        </label>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </article>
                            ))}
                        </div>
                    </div>
                );
            })}

            <div className={styles.saveBar}>
                {message && (
                    <p className={isError ? styles.errorMessage : styles.successMessage}>
                        {message}
                    </p>
                )}
                <button
                    type="button"
                    className={styles.saveButton}
                    onClick={handleSave}
                    disabled={isPending}
                >
                    {isPending ? "Đang lưu..." : "Lưu cài đặt"}
                </button>
            </div>
        </div>
    );
}
