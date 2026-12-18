"use server";

import { requireBusinessActionV1 } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { revalidatePath } from "next/cache";
import { scheduleSettingsSchema, addHolidaySchema, deleteHolidaySchema } from "./schema";
import { logger } from "@/infrastructure/logger";
import { withSuccessMessage } from "@/shared/types/actionResult";

/**
 * Cập nhật cấu hình lịch làm việc hành chính
 */
async function updateScheduleSettings(formData: FormData) {
    await requireBusinessActionV1(BUSINESS_ACTIONS.CALENDAR.SCHEDULE_UPDATE, undefined);

    const parsed = scheduleSettingsSchema.safeParse({
        workDays: formData.get("workDays"),
        workStartTime: formData.get("workStartTime"),
        workEndTime: formData.get("workEndTime"),
    });

    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { workDays, workStartTime, workEndTime } = parsed.data;

    try {
        await prisma.$transaction([
            prisma.systemSetting.upsert({
                where: { key: "work_days" },
                update: { value: workDays },
                create: { key: "work_days", value: workDays },
            }),
            prisma.systemSetting.upsert({
                where: { key: "work_start_time" },
                update: { value: workStartTime },
                create: { key: "work_start_time", value: workStartTime },
            }),
            prisma.systemSetting.upsert({
                where: { key: "work_end_time" },
                update: { value: workEndTime },
                create: { key: "work_end_time", value: workEndTime },
            }),
        ]);

        revalidatePath("/settings/calendar");
        return { success: true };
    } catch (err) {
        logger.error("Không thể cập nhật lịch làm việc", { errorType: err instanceof Error ? err.name : "UnknownError" });
        return { success: false, error: "Không thể cập nhật lịch. Vui lòng thử lại." };
    }
}

/**
 * Thêm ngày nghỉ lễ mới
 */
async function addHoliday(formData: FormData) {
    await requireBusinessActionV1(BUSINESS_ACTIONS.CALENDAR.HOLIDAY_CREATE, undefined);

    const parsed = addHolidaySchema.safeParse({
        date: formData.get("date"),
        name: formData.get("name"),
        isRecurring: formData.get("isRecurring") === "true",
    });

    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { date, name, isRecurring } = parsed.data;

    try {
        const holidayDate = new Date(date);
        
        // Kiểm tra xem ngày nghỉ này đã tồn tại hay chưa
        const existing = await prisma.holidayCalendar.findUnique({
            where: { date: holidayDate },
        });

        if (existing) {
            return { success: false, error: "Ngày nghỉ này đã tồn tại trên lịch." };
        }

        await prisma.holidayCalendar.create({
            data: {
                date: holidayDate,
                name,
                isRecurring,
            },
        });

        revalidatePath("/settings/calendar");
        return { success: true };
    } catch (err) {
        logger.error("Không thể thêm ngày nghỉ", { errorType: err instanceof Error ? err.name : "UnknownError" });
        return { success: false, error: "Không thể thêm ngày nghỉ. Vui lòng thử lại." };
    }
}

/**
 * Xóa ngày nghỉ lễ
 */
async function deleteHoliday(formData: FormData) {
    await requireBusinessActionV1(BUSINESS_ACTIONS.CALENDAR.HOLIDAY_DELETE, undefined);

    const parsed = deleteHolidaySchema.safeParse({
        id: formData.get("id"),
    });

    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { id } = parsed.data;

    try {
        await prisma.holidayCalendar.delete({
            where: { id },
        });

        revalidatePath("/settings/calendar");
        return { success: true };
    } catch (err) {
        logger.error("Không thể xóa ngày nghỉ", { errorType: err instanceof Error ? err.name : "UnknownError" });
        return { success: false, error: "Không thể xóa ngày nghỉ. Vui lòng thử lại." };
    }
}

async function runCalendarAction<T extends { success: boolean }>(
    action: () => Promise<T>,
    successMessage: string,
) {
    try {
        return withSuccessMessage(await action(), successMessage);
    } catch {
        return { success: false, error: "Không thể hoàn tất thao tác. Vui lòng thử lại." };
    }
}

export async function updateScheduleSettingsAction(formData: FormData) {
    return runCalendarAction(() => updateScheduleSettings(formData), "Cập nhật lịch làm việc thành công.");
}

export async function addHolidayAction(formData: FormData) {
    return runCalendarAction(() => addHoliday(formData), "Thêm ngày nghỉ thành công.");
}

export async function deleteHolidayAction(formData: FormData) {
    return runCalendarAction(() => deleteHoliday(formData), "Xóa ngày nghỉ thành công.");
}
