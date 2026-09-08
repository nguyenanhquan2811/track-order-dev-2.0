import "server-only";

import { prisma } from "@/infrastructure/db";
import type { Actor } from "@/modules/authz";
import { NOTIFICATION_EVENT_CATALOG } from "../catalog";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

/**
 * Lấy dữ liệu cho trang quản trị notification.
 * Trang này hiển thị event theo card và cho phép role:update sửa tập permission OR của từng event.
 */
export async function getNotificationManagementSettings(actor: Actor) {
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.NOTIFICATION.RULES_MANAGE, undefined).allowed) {
        throw new Error("Bạn không có quyền quản lý quy tắc thông báo.");
    }
    // 1. Lấy toàn bộ rule, permission đang được chọn và permission options cùng lúc.
    const [rules, permissions] = await Promise.all([
        prisma.notificationRule.findMany({
            include: {
                permissionRequirements: {
                    include: {
                        permission: {
                            select: { id: true, code: true, description: true },
                        },
                    },
                    orderBy: { permission: { code: "asc" } },
                },
            },
            orderBy: [{ eventCode: "asc" }, { id: "asc" }],
        }),
        prisma.permission.findMany({
            select: { id: true, code: true, description: true, group: true },
            orderBy: [{ group: "asc" }, { code: "asc" }],
        }),
    ]);

    // 2. Ghép policy duy nhất của từng event vào catalog để UI luôn giữ nhóm card ổn định.
    const rulesByEventCode = new Map(rules.map((rule) => [rule.eventCode, {
        id: rule.id,
        permissionIds: rule.permissionRequirements.map((requirement) => requirement.permissionId),
        permissions: rule.permissionRequirements.map((requirement) => requirement.permission),
        enabled: rule.enabled,
    }]));
    const events = NOTIFICATION_EVENT_CATALOG.map((catalogItem) => ({
        ...catalogItem,
        rule: rulesByEventCode.get(catalogItem.code) ?? null,
    }));

    return { events, permissions };
}

/**
 * Lấy các event mà actor có thể nhận theo permission hiện tại của role.
 * Event được hiển thị khi role có ít nhất một permission trong policy đang bật.
 */
export async function getPersonalNotificationSettings(actor: Actor) {
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.NOTIFICATION.PREFERENCES_VIEW, undefined).allowed) {
        throw new Error("Bạn không có quyền xem thiết lập thông báo.");
    }
    // 1. Lấy rule đang bật có ít nhất một permission giao với role hiện tại.
    const [eligibleRules, preferences] = await Promise.all([
        prisma.notificationRule.findMany({
            where: {
                enabled: true,
                permissionRequirements: {
                    some: {
                        permission: { code: { in: actor.permissions } },
                    },
                },
            },
            select: { eventCode: true },
        }),
        prisma.userNotificationPreference.findMany({
            where: { userId: actor.id },
            select: { eventCode: true, enabled: true },
        }),
    ]);

    // 2. Tạo map preference; event không có preference được bật mặc định.
    const preferenceByEvent = new Map(
        preferences.map((preference) => [preference.eventCode, preference.enabled]),
    );

    // 3. Ghép catalog với các event role hiện tại được phép nhận.
    const eligibleEventCodes = new Set(eligibleRules.map((rule) => rule.eventCode));
    const events = NOTIFICATION_EVENT_CATALOG
        .filter((catalogItem) => eligibleEventCodes.has(catalogItem.code))
        .map((catalogItem) => ({
            ...catalogItem,
            enabled: preferenceByEvent.get(catalogItem.code) ?? true,
        }));

    return {
        roleSlug: actor.roleSlug,
        events,
    };
}

export type NotificationManagementSettingsData = Awaited<ReturnType<typeof getNotificationManagementSettings>>;
export type PersonalNotificationSettingsData = Awaited<ReturnType<typeof getPersonalNotificationSettings>>;
