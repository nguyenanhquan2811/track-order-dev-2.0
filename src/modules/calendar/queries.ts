import { prisma } from "@/infrastructure/db";

// use Promise.all to fetch all settings at once
export async function getCalendarSettings() {
    const [settings] = await Promise.all([
        prisma.systemSetting.findMany({
            where: {
                key: { in: ["work_days", "work_start_time", "work_end_time"] }
            }
        })
    ]);

    // gán giá trị mặc định nếu không tìm thấy
    const workDays = settings.find(s => s.key === "work_days")?.value ?? "1,2,3,4,5,6";
    const workStartTime = settings.find(s => s.key === "work_start_time")?.value ?? "07:30";
    const workEndTime = settings.find(s => s.key === "work_end_time")?.value ?? "17:00";

    return {
        workDays,
        workStartTime,
        workEndTime
    };
}

export async function getHolidays() {
    return prisma.holidayCalendar.findMany({
        orderBy: {
            date: "asc"
        }
    });
}
