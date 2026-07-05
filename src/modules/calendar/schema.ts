import { z } from "zod";

export const scheduleSettingsSchema = z.object({
    workDays: z.string().regex(/^[0-6](,[0-6])*$/, "Danh sách ngày không hợp lệ"),
    workStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ bắt đầu không hợp lệ (định dạng HH:MM)"),
    workEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ kết thúc không hợp lệ (định dạng HH:MM)"),
});

export const addHolidaySchema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ (định dạng YYYY-MM-DD)"),
    name: z.string().min(1, "Tên ngày nghỉ không được để trống").max(100, "Tên ngày nghỉ quá dài"),
    isRecurring: z.boolean().default(false),
});

export const deleteHolidaySchema = z.object({
    id: z.coerce.number().int().positive("ID ngày nghỉ không hợp lệ"),
});
