import "server-only";

import { prisma } from "@/infrastructure/db";
import { OrderType, type Prisma } from "@prisma/client";


// Định dạng ngày thành chuỗi YYYY-MM-DD theo múi giờ Việt Nam (UTC+7)
// export function formatDateLocal(date: Date): string {
//     const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
//     const y = local.getUTCFullYear();
//     const m = String(local.getUTCMonth() + 1).padStart(2, "0");
//     const d = String(local.getUTCDate()).padStart(2, "0");
//     return `${y}-${m}-${d}`;
// }

// Kiểm tra xem ngày chỉ định có phải là ngày nghỉ hay không (bao gồm ngày nghỉ tuần và ngày lễ)
export function isSundayOrHoliday(
    date: Date,
    nonRecurringHolidays: Set<string>,
    recurringHolidays: Set<string>,
    workDays: Set<number>
): boolean {
    const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    const dayOfWeek = local.getUTCDay(); // 0 = Chủ nhật, 1 = Thứ 2, ..., 6 = Thứ 7

    // 1. Kiểm tra ngày nghỉ tuần (nếu ngày đó không nằm trong lịch làm việc)
    if (!workDays.has(dayOfWeek)) {
        return true;
    }

    const y = local.getUTCFullYear();
    const m = String(local.getUTCMonth() + 1).padStart(2, "0");
    const d = String(local.getUTCDate()).padStart(2, "0");

    // 2. Kiểm tra ngày lễ không lặp lại (YYYY-MM-DD)
    const dateStr = `${y}-${m}-${d}`;
    if (nonRecurringHolidays.has(dateStr)) {
        return true;
    }

    // 3. Kiểm tra ngày lễ lặp lại hàng năm (MM-DD)
    const monthDayStr = `${m}-${d}`;
    if (recurringHolidays.has(monthDayStr)) {
        return true;
    }

    return false;
}

/**
 * Hàm chính tính toán SLA Deadline dựa trên thời điểm tạo đơn và loại đơn hàng (UTC+7)
 * 
 * Quy tắc:
 * 1. Đơn "Gấp" (URGENT): Dự kiến giao = Thời điểm tạo đơn + 2 giờ (tính thẳng, không check hành chính)
 * 2. Đơn "Bình thường" (NORMAL4,NORMAL6,NORMAL8): Thời gian dự kiến giao = Thời điểm tạo đơn + (4,8,72) giờ làm việc hành chính tuỳ option khi tạo đơn
 *    - Nếu tạo ngoài giờ hành chính, thời điểm bắt đầu được điều chỉnh:
 *        * Trước giờ bắt đầu => Bắt đầu tính từ giờ bắt đầu cùng ngày.
 *        * Sau giờ kết thúc => Bắt đầu tính từ giờ bắt đầu ngày làm việc kế tiếp.
 *    - Nếu Dự kiến giao (+4h,8h,72h) trong giờ hành chính => lấy thời điểm này.
 *    - Nếu Dự kiến giao (+4h,8h,72h) > giờ kết thúc ngày hôm đó => Số giờ dư ra (overdue) sẽ được cộng dồn vào giờ bắt đầu ngày làm việc tiếp theo.
 * 
 * @param createdAt Thời điểm tạo đơn hàng (Date)
 * @param orderType Loại đơn hàng (NORMAL4,NORMAL6,NORMAL8 / URGENT)
 * @returns Date thời điểm hết hạn SLA
 */
type SlaDbClient = {
    holidayCalendar: {
        findMany(args?: Prisma.HolidayCalendarFindManyArgs): Promise<Array<{ date: Date; isRecurring: boolean }>>;
    };
    systemSetting: {
        findMany(args?: Prisma.SystemSettingFindManyArgs): Promise<Array<{ key: string; value: string }>>;
    };
};

export async function calculateSlaDeadline(
    createdAt: Date,
    orderType: OrderType,
    dbClient: SlaDbClient = prisma
): Promise<Date> {
    if (orderType === OrderType.URGENT) {
        return new Date(createdAt.getTime() + 2 * 60 * 60 * 1000);
    }

    // Lấy holidays
    const holidays = await dbClient.holidayCalendar.findMany({
        select: { date: true, isRecurring: true }
    });
    const nonRecurringHolidays = new Set<string>();
    const recurringHolidays = new Set<string>();

    for (const h of holidays) {
        const local = new Date(h.date.getTime() + 7 * 60 * 60 * 1000);
        const y = local.getUTCFullYear();
        const m = String(local.getUTCMonth() + 1).padStart(2, "0");
        const d = String(local.getUTCDate()).padStart(2, "0");
        if (h.isRecurring) {
            recurringHolidays.add(`${m}-${d}`);
        } else {
            nonRecurringHolidays.add(`${y}-${m}-${d}`);
        }
    }

    // Lấy config ngày hoạt động và giờ làm việc từ database
    const settings = await dbClient.systemSetting.findMany({
        where: {
            key: { in: ["work_days", "work_start_time", "work_end_time"] }
        }
    });

    // gán vào biến để thực hiện tính toán, nếu k có thì set mặc định
    const workDaysSetting = settings.find(s => s.key === "work_days")?.value ?? "1,2,3,4,5,6";
    const workStartSetting = settings.find(s => s.key === "work_start_time")?.value ?? "07:30";
    const workEndSetting = settings.find(s => s.key === "work_end_time")?.value ?? "17:00";

    // convert sang array number và set
    const rawWorkDays = new Set(workDaysSetting.split(",").map(Number).filter(n => !Number.isNaN(n)));
    const workDays = rawWorkDays.size > 0 ? rawWorkDays : new Set([1, 2, 3, 4, 5, 6]);

    // convert sang array number và set giờ bắt đầu
    const [startHour, startMinute] = workStartSetting.split(":").map(Number);
    // convert sang array number và set giờ kết thúc
    const [endHourRaw, endMinuteRaw] = workEndSetting.split(":").map(Number);

    const startMinutes = startHour * 60 + startMinute;
    const rawEndMinutes = endHourRaw * 60 + endMinuteRaw;
    const endMinutes = rawEndMinutes > startMinutes ? rawEndMinutes : startMinutes + (9 * 60 + 30);
    const endHour = Math.floor(endMinutes / 60);
    const endMinute = endMinutes % 60;

    // Chuyển sang local time (UTC+7) để tính toán
    const localCreated = new Date(createdAt.getTime() + 7 * 60 * 60 * 1000);
    const startTime = new Date(localCreated);

    // 1. Điều chỉnh điểm bắt đầu theo giờ hành chính
    const hour = startTime.getUTCHours();
    const minute = startTime.getUTCMinutes();
    const currentMinutes = hour * 60 + minute;

    if (currentMinutes < startMinutes) {
        startTime.setUTCHours(startHour, startMinute, 0, 0);
    } else if (currentMinutes >= endMinutes) {
        startTime.setUTCHours(startHour, startMinute, 0, 0);
        startTime.setUTCDate(startTime.getUTCDate() + 1);
    }

    // 2. Skip ngày nghỉ
    let initialHolidayGuard = 0;
    while (isSundayOrHoliday(startTime, nonRecurringHolidays, recurringHolidays, workDays) && initialHolidayGuard < 365) {
        initialHolidayGuard++;
        startTime.setUTCDate(startTime.getUTCDate() + 1);
        startTime.setUTCHours(startHour, startMinute, 0, 0);
    }

    // tính giờ làm việc 1 ngày 
    const workMinutes = Math.max(endMinutes - startMinutes, 60);
    const workHours = workMinutes / 60;

    // 3. ===== Tính expected = start + 4/8/72 giờ làm việc (4 * 60 * 60 * 1000 ms) ================================================================
    const expected = new Date(startTime.getTime() + (orderType === "NORMAL4" ? 4 : orderType === "NORMAL6" ? 8 : workHours * 3) * 60 * 60 * 1000);
    // =============================================================================================================================================


    // 4. Nếu expected vẫn trong ngày (trước giờ kết thúc hành chính)
    const endOfDay = new Date(startTime);
    endOfDay.setUTCHours(endHour, endMinute, 0, 0);

    if (expected.getTime() <= endOfDay.getTime()) {
        return new Date(expected.getTime() - 7 * 60 * 60 * 1000); // convert back to UTC
    }

    // 5. Vượt quá giờ kết thúc hành chính -> chuyển sang ngày làm việc tiếp theo
    let overdueMs = expected.getTime() - endOfDay.getTime();
    const dailyWorkingMs = workMinutes * 60 * 1000;

    let nextDay = new Date(startTime);
    let loopGuard = 0;
    while (overdueMs > 0 && loopGuard < 365) {
        loopGuard++;
        nextDay.setUTCDate(nextDay.getUTCDate() + 1);
        nextDay.setUTCHours(startHour, startMinute, 0, 0);

        let holidayGuard = 0;
        while (isSundayOrHoliday(nextDay, nonRecurringHolidays, recurringHolidays, workDays) && holidayGuard < 365) {
            holidayGuard++;
            nextDay.setUTCDate(nextDay.getUTCDate() + 1);
            nextDay.setUTCHours(startHour, startMinute, 0, 0);
        }

        if (overdueMs <= dailyWorkingMs) {
            nextDay = new Date(nextDay.getTime() + overdueMs);
            overdueMs = 0;
        } else {
            overdueMs -= dailyWorkingMs;
        }
    }

    return new Date(nextDay.getTime() - 7 * 60 * 60 * 1000); // convert back to UTC
}
