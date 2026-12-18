import { z } from "zod";
import { NOTIFICATION_EVENT_CATALOG } from "../catalog";

const notificationEventCodes = NOTIFICATION_EVENT_CATALOG.map((event) => event.code) as [string, ...string[]];

/**
 * Payload quản trị: mỗi rule có nhiều permission, user chỉ cần có một quyền trong danh sách.
 */
export const updateNotificationRulesSchema = z.object({
    rules: z.array(z.object({
        id: z.coerce.number().int().positive(),
        permissionIds: z.array(z.coerce.number().int().positive())
            .min(1, "Mỗi sự kiện cần chọn ít nhất một quyền."),
        enabled: z.boolean(),
    })).min(1, "Cần ít nhất một quy tắc thông báo."),
});

/**
 * Payload cá nhân: user chỉ bật/tắt những event đã được role cho phép nhận.
 */
export const updateOwnNotificationPreferencesSchema = z.object({
    preferences: z.array(z.object({
        eventCode: z.enum(notificationEventCodes),
        enabled: z.boolean(),
    })).min(1, "Cần ít nhất một lựa chọn thông báo."),
});
