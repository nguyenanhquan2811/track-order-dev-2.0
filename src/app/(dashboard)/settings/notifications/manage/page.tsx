import { requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { getNotificationManagementSettings } from "@/modules/notifications/settings/queries";
import { NotificationSettingsClient } from "../NotificationSettingsClient";
import styles from "../page.module.css";
import { getPushHealthSnapshot } from "@/modules/notifications/push/health";

function formatTimestamp(value: string | null): string {
    if (!value) return "Chưa có";
    return new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "short",
        timeStyle: "medium",
        timeZone: "Asia/Ho_Chi_Minh",
    }).format(new Date(value));
}

export const metadata = {
    title: "Quản lý notification | Thuận Phúc Track Order",
    description: "Thiết lập permission được phép nhận từng notification event.",
};

/** Trang quản trị policy notification, yêu cầu role:update ở cả page và server action. */
export default async function ManageNotificationSettingsPage() {
    // 1. Chặn truy cập trực tiếp khi actor không có role:update.
    await requirePermissionV2(PERMISSIONS.ROLE.UPDATE);

    // 2. Nạp rule và danh sách permission để cấu hình.
    const [settings, pushHealth] = await Promise.all([
        getNotificationManagementSettings(),
        getPushHealthSnapshot(),
    ]);

    // 3. Render card event theo domain, kèm link quay lại preference cá nhân.
    return (
        <section className={styles.container}>
            <div className={styles.header}>
                <div>
                    <h1 className={styles.title}>Quản lý Thông báo</h1>
                    <p className={styles.description}>Mỗi Sự kiện sẽ gửi Thông báo đến User có ít nhất một quyền được chọn.</p>
                </div>
            </div>

            <section className={styles.workerPanel}>
                <div className={styles.workerPanelHeader}>
                    <div>
                        <h2 className={styles.pushCardTitle}>Web Push worker</h2>
                        <p className={styles.eventDescription}>
                            Cron gần nhất thành công: {formatTimestamp(pushHealth.worker?.lastCronSuccessAt ?? null)}
                        </p>
                    </div>
                    <span className={pushHealth.healthy ? styles.healthOk : styles.healthError}>
                        {pushHealth.healthy ? "Hoạt động" : "Cần kiểm tra"}
                    </span>
                </div>
                {!pushHealth.healthy && (
                    <p className={styles.workerAlert}>
                        {pushHealth.reasons.includes("CRON_STALE") && "Cron không thành công quá 3 phút. "}
                        {pushHealth.reasons.includes("QUEUE_STALE") && "Queue có delivery chờ quá 5 phút."}
                    </p>
                )}
                <div className={styles.workerMetrics}>
                    <div><strong>{pushHealth.queue.pending}</strong><span>Pending</span></div>
                    <div><strong>{pushHealth.queue.retry}</strong><span>Retry</span></div>
                    <div><strong>{pushHealth.queue.processing}</strong><span>Processing</span></div>
                    <div><strong>{pushHealth.queue.dead}</strong><span>Dead</span></div>
                    <div><strong>{pushHealth.queue.cancelled}</strong><span>Cancelled</span></div>
                </div>
                <p className={styles.workerMeta}>
                    Delivery cũ nhất đang chờ: {formatTimestamp(pushHealth.queue.oldestPendingAt)}
                    {pushHealth.worker?.lastError ? ` · Lỗi gần nhất: ${pushHealth.worker.lastError}` : ""}
                </p>
            </section>

            <NotificationSettingsClient initialSettings={settings} />
        </section>
    );
}
