import Link from "next/link";
import { requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { getNotificationManagementSettings } from "@/modules/notifications/settings/queries";
import { NotificationSettingsClient } from "../NotificationSettingsClient";
import styles from "../page.module.css";

export const metadata = {
    title: "Quản lý notification | Thuận Phúc Track Order",
    description: "Thiết lập permission được phép nhận từng notification event.",
};

/** Trang quản trị policy notification, yêu cầu role:update ở cả page và server action. */
export default async function ManageNotificationSettingsPage() {
    // 1. Chặn truy cập trực tiếp khi actor không có role:update.
    await requirePermissionV2(PERMISSIONS.ROLE.UPDATE);

    // 2. Nạp rule và danh sách permission để cấu hình.
    const settings = await getNotificationManagementSettings();

    // 3. Render card event theo domain, kèm link quay lại preference cá nhân.
    return (
        <section className={styles.container}>
            <div className={styles.header}>
                <div>
                    <h1 className={styles.title}>Quản lý Thông báo</h1>
                    <p className={styles.description}>Mỗi Sự kiện sẽ gửi Thông báo đến User có ít nhất một quyền được chọn.</p>
                </div>
            </div>

            <NotificationSettingsClient initialSettings={settings} />
        </section>
    );
}
