import { requireBusinessActionV1 } from "@/modules/authz";
import { CalendarDays } from "lucide-react";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { getCalendarSettings, getHolidays } from "@/modules/calendar/queries";
import { CalendarClient } from "./CalendarClient";
import styles from "./page.module.css";

export const metadata = {
    title: "Cấu hình Lịch & Ngày nghỉ | Thuận Phúc Track Order",
    description: "Cấu hình lịch làm việc hành chính tuần và ngày nghỉ lễ của công ty.",
};

export default async function CalendarSettingsPage() {
    await requireBusinessActionV1(BUSINESS_ACTIONS.CALENDAR.MANAGE_PAGE_VIEW, undefined);

    // 3. Truy vấn dữ liệu từ database
    const settings = await getCalendarSettings();
    const holidays = await getHolidays();

    return (
        <section className={styles.container}>
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <CalendarDays size={24} className={styles.titleIcon} />
                        Cấu hình Lịch & Ngày nghỉ
                    </h1>
                    <p className={styles.description}>
                        Thiết lập lịch làm việc tuần, giờ hành chính và danh sách ngày nghỉ lễ để tính toán thời hạn SLA chính xác.
                    </p>
                </div>
            </div>

            <CalendarClient initialSettings={settings} holidays={holidays} />
        </section>
    );
}
