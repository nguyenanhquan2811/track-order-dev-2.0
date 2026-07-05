"use server";

import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { revalidatePath } from "next/cache";
import { scheduleSettingsSchema, addHolidaySchema, deleteHolidaySchema } from "./schema";

/**
 * Cập nhật cấu hình lịch làm việc hành chính
 */
export async function updateScheduleSettingsAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.SYSTEM_SETTING.VIEW_MANAGE);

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
        console.error("updateScheduleSettingsAction error:", err);
        return { success: false, error: "Lỗi hệ thống khi cập nhật cấu hình." };
    }
}

/**
 * Thêm ngày nghỉ lễ mới
 */
export async function addHolidayAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.SYSTEM_SETTING.VIEW_MANAGE);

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
        console.error("addHolidayAction error:", err);
        return { success: false, error: "Lỗi hệ thống khi thêm ngày nghỉ." };
    }
}

/**
 * Xóa ngày nghỉ lễ
 */
export async function deleteHolidayAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.SYSTEM_SETTING.VIEW_MANAGE);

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
        console.error("deleteHolidayAction error:", err);
        return { success: false, error: "Lỗi hệ thống khi xóa ngày nghỉ." };
    }
}
