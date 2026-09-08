import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { Bell } from "lucide-react";
import { getPersonalNotificationSettings } from "@/modules/notifications/settings/queries";
import { PersonalNotificationSettingsClient } from "./PersonalNotificationSettingsClient";
import styles from "./page.module.css";
import { PushDeviceCard } from "./PushDeviceCard";

export const metadata = {
    title: "Thông báo của tôi | Thuận Phúc Track Order",
    description: "Bật hoặc tắt các thông báo bạn muốn nhận.",
};

/**
 * Trang preference cá nhân. Mọi user active đều vào được nhưng chỉ thấy event role của họ đủ quyền nhận.
 */
export default async function NotificationSettingsPage() {
    // 1. Xác thực actor và đọc permission hiện tại trực tiếp từ database.
    const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.NOTIFICATION.PREFERENCES_VIEW, undefined);

    // 2. Resolve những event actor có thể nhận theo policy permission OR.
    const settings = await getPersonalNotificationSettings(actor);
    // 3. Render preference cá nhân; link quản trị chỉ hiện với role:update.
    return (
        <section className={styles.container}>
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <Bell size={24} className={styles.titleIcon} />
                        Thông báo của tôi
                    </h1>
                    <p className={styles.description}>
                        Bật hoặc tắt những thông báo bạn muốn nhận.
                    </p>
                </div>
            </div>

            <PushDeviceCard />
            <PersonalNotificationSettingsClient initialSettings={settings} />
        </section>
    );
}
