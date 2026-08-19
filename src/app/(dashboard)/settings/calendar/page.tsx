import { requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { getCalendarSettings, getHolidays } from "@/modules/calendar/queries";
import { CalendarClient } from "./CalendarClient";
import styles from "./page.module.css";

export const metadata = {
    title: "Cấu hình Lịch & Ngày nghỉ | Thuận Phúc Track Order",
    description: "Cấu hình lịch làm việc hành chính tuần và ngày nghỉ lễ của công ty.",
};

export default async function CalendarSettingsPage() {
    await requirePermissionV2(PERMISSIONS.SYSTEM_SETTING.VIEW_MANAGE);

    // 3. Truy vấn dữ liệu từ database
    const settings = await getCalendarSettings();
    const holidays = await getHolidays();

    return (
        <section className={styles.container}>
            <div className={styles.header}>
                <div className={styles.titleBlock}>
                    <h1 className={styles.title}>Cấu hình Lịch & Ngày nghỉ</h1>
                    <p className={styles.description}>
                        Thiết lập lịch làm việc tuần, giờ hành chính và danh sách ngày nghỉ lễ để tính toán thời hạn SLA chính xác.
                    </p>
                </div>
            </div>

            <CalendarClient initialSettings={settings} holidays={holidays} />
        </section>
    );
}
