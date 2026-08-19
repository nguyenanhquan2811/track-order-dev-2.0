import { describe, expect, it } from "vitest";
import { NOTIFICATION_EVENT_CODES } from "../catalog";
import {
    updateNotificationRulesSchema,
    updateOwnNotificationPreferencesSchema,
} from "./schema";

describe("notification settings schemas", () => {
    it("cho phép một rule nhận nhiều permission theo logic OR", () => {
        // 1. Parse payload quản trị có hai permission được chọn cho một rule.
        const result = updateNotificationRulesSchema.safeParse({
            rules: [{ id: 1, permissionIds: [11, 12], enabled: true }],
        });

        // 2. Payload nhiều permission phải hợp lệ để resolver áp dụng OR.
        expect(result.success).toBe(true);
    });

    it("từ chối rule không có permission nào", () => {
        // 1. Parse rule rỗng không có điều kiện permission.
        const result = updateNotificationRulesSchema.safeParse({
            rules: [{ id: 1, permissionIds: [], enabled: true }],
        });

        // 2. Không cho phép tạo rule rỗng gây mơ hồ về quyền nhận.
        expect(result.success).toBe(false);
    });

    it("chỉ nhận event code nằm trong notification catalog", () => {
        // 1. Parse preference hợp lệ dùng catalog code.
        const validResult = updateOwnNotificationPreferencesSchema.safeParse({
            preferences: [{
                eventCode: NOTIFICATION_EVENT_CODES.ORDER_CREATED,
                enabled: false,
            }],
        });

        // 2. Parse preference có event code không tồn tại.
        const invalidResult = updateOwnNotificationPreferencesSchema.safeParse({
            preferences: [{ eventCode: "unknown.event", enabled: true }],
        });

        expect(validResult.success).toBe(true);
        expect(invalidResult.success).toBe(false);
    });
});
