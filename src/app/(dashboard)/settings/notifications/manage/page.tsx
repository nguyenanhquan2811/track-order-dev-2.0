import { requireBusinessActionV1 } from "@/modules/authz";
import { Settings } from "lucide-react";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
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
    title: "Quản lý thông báo | Thuận Phúc Track Order",
    description: "Thiết lập quyền được nhận từng loại thông báo.",
};

/** Trang quản trị policy notification, yêu cầu role:update ở cả page và server action. */
export default async function ManageNotificationSettingsPage() {
    // 1. Chặn truy cập trực tiếp khi actor không có role:update.
    const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.NOTIFICATION.RULES_MANAGE, undefined);

    // 2. Nạp rule và danh sách permission để cấu hình.
    const [settings, pushHealth] = await Promise.all([
        getNotificationManagementSettings(actor),
        getPushHealthSnapshot(),
    ]);

    // 3. Render card event theo domain, kèm link quay lại preference cá nhân.
    return (
        <section className={styles.container}>
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <Settings size={24} className={styles.titleIcon} />
                        Quản lý Thông báo
                    </h1>
                    <p className={styles.description}>Mỗi Sự kiện sẽ gửi Thông báo đến User có ít nhất một quyền được chọn.</p>
                </div>
            </div>

            <section className={styles.workerPanel}>
                <div className={styles.workerPanelHeader}>
                    <div>
                        <h2 className={styles.pushCardTitle}>Dịch vụ gửi thông báo</h2>
                        <p className={styles.eventDescription}>
                            Lần xử lý gần nhất: {formatTimestamp(pushHealth.worker?.lastCronSuccessAt ?? null)}
                        </p>
                    </div>
                    <span className={pushHealth.healthy ? styles.healthOk : styles.healthError}>
                        {pushHealth.healthy ? "Hoạt động" : "Cần kiểm tra"}
                    </span>
                </div>
                {!pushHealth.healthy && (
                    <p className={styles.workerAlert}>
                        {pushHealth.reasons.includes("CONFIGURATION_ERROR") && "Cấu hình Web Push/VAPID không hợp lệ. "}
                        {pushHealth.reasons.includes("CRON_STALE") && "Dịch vụ chưa xử lý thành công trong 12 phút. "}
                        {pushHealth.reasons.includes("QUEUE_STALE") && "Có thông báo đã đến hạn nhưng chờ gửi quá 5 phút. "}
                        {pushHealth.reasons.includes("PROCESSING_STALE") && "Có lượt gửi bị khóa xử lý quá 6 phút."}
                    </p>
                )}
                <div className={styles.workerMetrics}>
                    <div><strong>{pushHealth.queue.pending}</strong><span>Đang chờ</span></div>
                    <div><strong>{pushHealth.queue.retry}</strong><span>Chờ thử lại</span></div>
                    <div><strong>{pushHealth.queue.processing}</strong><span>Đang gửi</span></div>
                    <div><strong>{pushHealth.queue.dead}</strong><span>Không gửi được</span></div>
                    <div><strong>{pushHealth.queue.cancelled}</strong><span>Đã hủy</span></div>
                </div>
                <p className={styles.workerMeta}>
                    Thông báo quá hạn lâu nhất: {formatTimestamp(pushHealth.queue.oldestOverdueAt)}
                    {pushHealth.queue.oldestProcessingLockedAt
                        ? ` · Lượt xử lý bị kẹt từ: ${formatTimestamp(pushHealth.queue.oldestProcessingLockedAt)}`
                        : ""}
                    {pushHealth.worker?.lastError ? " · Có lỗi gửi thông báo gần đây." : ""}
                </p>
            </section>

            <NotificationSettingsClient initialSettings={settings} />
        </section>
    );
}
