"use server";

import { revalidatePath } from "next/cache";
import { requireBusinessActionV1 } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import {
    updateNotificationRulesSchema,
    updateOwnNotificationPreferencesSchema,
} from "./schema";
import { logger } from "@/infrastructure/logger";
import { withSuccessMessage } from "@/shared/types/actionResult";

/**
 * Cập nhật policy quản trị: mỗi event giữ một rule, danh sách permission được thay theo logic OR.
 */
async function updateNotificationRules(input: unknown) {
    // 1. Chỉ actor có role:update được thay đổi điều kiện nhận notification của toàn hệ thống.
    const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.NOTIFICATION.RULES_UPDATE, undefined);

    // 2. Validate payload trước khi có bất kỳ database write nào.
    const parsed = updateNotificationRulesSchema.safeParse(input);
    if (!parsed.success) {
        return { success: false, error: "Cài đặt thông báo chưa hợp lệ." };
    }

    const ruleIds = parsed.data.rules.map((rule) => rule.id);
    const uniqueRuleIds = new Set(ruleIds);
    const permissionIds = Array.from(new Set(
        parsed.data.rules.flatMap((rule) => rule.permissionIds),
    ));

    if (uniqueRuleIds.size !== ruleIds.length) {
        return { success: false, error: "Dữ liệu cài đặt bị trùng. Vui lòng tải lại trang." };
    }

    const hasDuplicatePermissionInRule = parsed.data.rules.some((rule) =>
        new Set(rule.permissionIds).size !== rule.permissionIds.length,
    );

    if (hasDuplicatePermissionInRule) {
        return { success: false, error: "Một quyền đang được chọn nhiều lần." };
    }

    try {
        // 3. Đọc policy hiện tại và xác nhận mọi permission trong payload thực sự tồn tại.
        const [currentRules, permissionCount] = await Promise.all([
            prisma.notificationRule.findMany({
                where: { id: { in: ruleIds } },
                select: {
                    id: true,
                    enabled: true,
                    permissionRequirements: {
                        select: { permissionId: true },
                    },
                },
            }),
            prisma.permission.count({ where: { id: { in: permissionIds } } }),
        ]);

        if (currentRules.length !== ruleIds.length || permissionCount !== permissionIds.length) {
            return { success: false, error: "Cài đặt thông báo không còn hợp lệ. Vui lòng tải lại trang." };
        }

        // 4. So sánh payload với policy hiện tại để chỉ giữ lại các thay đổi thực sự.
        const currentRulesById = new Map(currentRules.map((rule) => [rule.id, rule]));
        const policyChanges = parsed.data.rules.map((rule) => {
            const currentRule = currentRulesById.get(rule.id)!;
            const currentPermissionIds = new Set(
                currentRule.permissionRequirements.map((requirement) => requirement.permissionId),
            );
            const nextPermissionIds = new Set(rule.permissionIds);
            const permissionIdsToDelete = [...currentPermissionIds]
                .filter((permissionId) => !nextPermissionIds.has(permissionId));
            const permissionIdsToCreate = [...nextPermissionIds]
                .filter((permissionId) => !currentPermissionIds.has(permissionId));

            return {
                ruleId: rule.id,
                enabledChanged: currentRule.enabled !== rule.enabled,
                nextEnabled: rule.enabled,
                permissionIdsToDelete,
                permissionIdsToCreate,
            };
        });
        const changedRuleIds = policyChanges
            .filter((change) => change.enabledChanged
                || change.permissionIdsToDelete.length > 0
                || change.permissionIdsToCreate.length > 0)
            .map((change) => change.ruleId);

        if (changedRuleIds.length === 0) {
            return { success: true };
        }

        // 5. Gom các thay đổi cùng loại để chỉ chạy bulk query cần thiết trong một transaction.
        const enabledRuleIds = policyChanges
            .filter((change) => change.enabledChanged && change.nextEnabled)
            .map((change) => change.ruleId);
        const disabledRuleIds = policyChanges
            .filter((change) => change.enabledChanged && !change.nextEnabled)
            .map((change) => change.ruleId);
        const permissionOnlyChangedRuleIds = policyChanges
            .filter((change) => !change.enabledChanged
                && (change.permissionIdsToDelete.length > 0 || change.permissionIdsToCreate.length > 0))
            .map((change) => change.ruleId);
        const permissionLinksToDelete = policyChanges.flatMap((change) =>
            change.permissionIdsToDelete.map((permissionId) => ({
                notificationRuleId: change.ruleId,
                permissionId,
            })),
        );
        const permissionLinksToCreate = policyChanges.flatMap((change) =>
            change.permissionIdsToCreate.map((permissionId) => ({
                notificationRuleId: change.ruleId,
                permissionId,
            })),
        );

        // 6. Ghi riêng các rule/permission đã thay đổi; permission giữ nguyên không bị đụng đến.
        await prisma.$transaction(
            [
                ...(permissionOnlyChangedRuleIds.length > 0
                    ? [prisma.notificationRule.updateMany({
                        where: { id: { in: permissionOnlyChangedRuleIds } },
                        data: { updatedById: actor.id },
                    })]
                    : []),
                ...(enabledRuleIds.length > 0
                    ? [prisma.notificationRule.updateMany({
                        where: { id: { in: enabledRuleIds } },
                        data: { enabled: true, updatedById: actor.id },
                    })]
                    : []),
                ...(disabledRuleIds.length > 0
                    ? [prisma.notificationRule.updateMany({
                        where: { id: { in: disabledRuleIds } },
                        data: { enabled: false, updatedById: actor.id },
                    })]
                    : []),
                ...(permissionLinksToDelete.length > 0
                    ? [prisma.notificationRulePermission.deleteMany({
                        where: { OR: permissionLinksToDelete },
                    })]
                    : []),
                ...(permissionLinksToCreate.length > 0
                    ? [prisma.notificationRulePermission.createMany({
                        data: permissionLinksToCreate,
                    })]
                    : []),
            ],
        );

        // 7. Làm mới cả trang quản trị và màn hình preference cá nhân bị ảnh hưởng.
        revalidatePath("/settings/notifications/manage");
        revalidatePath("/settings/notifications");
        return { success: true };
    } catch (error) {
        logger.error("Không thể cập nhật quy tắc thông báo", {
            errorType: error instanceof Error ? error.name : "UnknownError",
        });
        return { success: false, error: "Không thể cập nhật cài đặt thông báo. Vui lòng thử lại." };
    }
}

/**
 * Cập nhật preference của chính actor. Permission hệ thống luôn được kiểm tra lại ở backend.
 */
async function updateOwnNotificationPreferences(input: unknown) {
    // 1. Mọi user active có thể điều chỉnh preference của chính mình.
    const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.NOTIFICATION.PREFERENCES_UPDATE, undefined);

    // 2. Validate event code và trạng thái bật/tắt.
    const parsed = updateOwnNotificationPreferencesSchema.safeParse(input);
    if (!parsed.success) {
        return { success: false, error: "Lựa chọn thông báo chưa hợp lệ." };
    }

    const eventCodes = parsed.data.preferences.map((preference) => preference.eventCode);
    const uniqueEventCodes = new Set(eventCodes);
    if (uniqueEventCodes.size !== eventCodes.length) {
        return { success: false, error: "Lựa chọn thông báo bị trùng. Vui lòng tải lại trang." };
    }

    // 3. Chỉ giữ các event mà role hiện tại đạt ít nhất một permission của rule đang bật.
    const eligibleRules = await prisma.notificationRule.findMany({
        where: {
            eventCode: { in: eventCodes },
            enabled: true,
            permissionRequirements: {
                some: { permission: { code: { in: actor.permissions } } },
            },
        },
        select: { eventCode: true },
    });
    const eligibleEventCodes = new Set(eligibleRules.map((rule) => rule.eventCode));

    if (eventCodes.some((eventCode) => !eligibleEventCodes.has(eventCode))) {
        return { success: false, error: "Bạn không được phép cấu hình một hoặc nhiều loại thông báo đã chọn." };
    }

    try {
        // 4. Upsert preference theo userId + eventCode; không thay đổi policy chung.
        await prisma.$transaction(
            parsed.data.preferences.map((preference) =>
                prisma.userNotificationPreference.upsert({
                    where: {
                        userId_eventCode: {
                            userId: actor.id,
                            eventCode: preference.eventCode,
                        },
                    },
                    update: { enabled: preference.enabled },
                    create: {
                        userId: actor.id,
                        eventCode: preference.eventCode,
                        enabled: preference.enabled,
                    },
                }),
            ),
        );

        // 5. Làm mới danh sách preference của actor hiện tại.
        revalidatePath("/settings/notifications");
        return { success: true };
    } catch (error) {
        logger.error("Không thể cập nhật lựa chọn thông báo", {
            errorType: error instanceof Error ? error.name : "UnknownError",
        });
        return { success: false, error: "Không thể lưu lựa chọn thông báo. Vui lòng thử lại." };
    }
}

async function runNotificationSettingsAction<T extends { success: boolean }>(
    action: () => Promise<T>,
    successMessage: string,
) {
    try {
        return withSuccessMessage(await action(), successMessage);
    } catch {
        return { success: false, error: "Không thể lưu cài đặt thông báo. Vui lòng thử lại." };
    }
}

export async function updateNotificationRulesAction(input: unknown) {
    return runNotificationSettingsAction(
        () => updateNotificationRules(input),
        "Cập nhật quy tắc thông báo thành công.",
    );
}

export async function updateOwnNotificationPreferencesAction(input: unknown) {
    return runNotificationSettingsAction(
        () => updateOwnNotificationPreferences(input),
        "Cập nhật lựa chọn thông báo thành công.",
    );
}
