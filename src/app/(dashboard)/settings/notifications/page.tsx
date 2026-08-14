import { auth } from "@/infrastructure/auth";
import { PERMISSIONS } from "@/permissions/registry";
import { requirePermission } from "@/permissions/server";
import { getNotificationSettings } from "@/modules/notifications/settings/queries";
import { NotificationSettingsClient } from "./NotificationSettingsClient";
import styles from "./page.module.css";

export const metadata = {
    title: "Cài đặt thông báo | Thuận Phúc Track Order",
    description: "Thiết lập event và quyền cần có để nhận thông báo.",
};

/**
 * Trang server bảo vệ settings bằng role:update và nạp rule trực tiếp từ database.
 */
export default async function NotificationSettingsPage() {
    // 1. Chặn truy cập trực tiếp nếu user không có quyền cập nhật role
    const session = await auth();
    requirePermission(session, PERMISSIONS.ROLE.UPDATE);

    // 2. Nạp catalog, notification rules và permission options
    const settings = await getNotificationSettings();

    // 3. Giao phần tương tác chỉnh sửa cho client component
    return (
        <section className={styles.container}>
            <div className={styles.header}>
                <div>
                    <h1 className={styles.title}>Cài đặt thông báo</h1>
                    <p className={styles.description}>
                        Quyết định event nào tạo thông báo và quyền tối thiểu user phải có để nhận.
                    </p>
                </div>
            </div>

            <NotificationSettingsClient initialSettings={settings} />
        </section>
    );
}
