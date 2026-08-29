import { Prisma } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";
import type { NotificationEventDraft } from "../types";

interface NotificationRuleForResolution {
    excludeActor: boolean;
    permissionRequirements: {
        permission: { code: string };
    }[];
}

export interface ResolvedNotificationRecipient {
    userId: number;
    viewerPermissions: string[];
}

/**
 * Resolve người nhận từ một policy event duy nhất.
 * User active có ít nhất một permission trong policy sẽ nhận khi họ được xem order:
 * có quyền xem toàn bộ, hoặc là người tạo/người giao hiện tại của order.
 * Preference cá nhân và cấu hình loại actor được áp dụng sau cùng.
 */
export async function resolveNotificationRecipients(
    tx: Prisma.TransactionClient,
    event: NotificationEventDraft,
    rule: NotificationRuleForResolution | null,
): Promise<ResolvedNotificationRecipient[]> {
    if (!rule) return [];

    // 1. Lấy tập permission OR của event; rule không có permission thì không có người nhận.
    const permissionCodes = rule.permissionRequirements.map(({ permission }) => permission.code);

    if (permissionCodes.length === 0) return [];

    // 2. User không có quyền xem toàn bộ chỉ được nhận notification của order do mình tạo/giao.
    const relatedUserIds = Array.from(new Set([
        event.orderCreatorId,
        event.currentDeliveryPersonId,
    ].filter((id): id is number => typeof id === "number")));

    // 3. Lọc đồng thời permission của event và phạm vi xem order ngay tại database.
    const users = await tx.user.findMany({
        where: {
            isActive: true,
            AND: [
                {
                    role: {
                        rolePermissions: {
                            some: { permission: { code: { in: permissionCodes } } },
                        },
                    },
                },
                {
                    OR: [
                        {
                            role: {
                                rolePermissions: {
                                    some: { permission: { code: { in: [PERMISSIONS.ORDER.VIEW_ENTIRE, PERMISSIONS.ORDER.UPDATE_INFOR] } } },
                                },
                            },
                        },
                        { id: { in: relatedUserIds } },
                    ],
                },
            ],
        },
        select: {
            id: true,
            role: {
                select: {
                    rolePermissions: {
                        select: {
                            permission: { select: { code: true } },
                        },
                    },
                },
            },
        },
    });

    // 4. User có thể tự tắt event được phép nhận; không có preference nghĩa là bật mặc định.
    const mutedPreferences = await tx.userNotificationPreference.findMany({
        where: {
            eventCode: event.eventCode,
            enabled: false,
            userId: { in: users.map((user) => user.id) },
        },
        select: { userId: true },
    });
    const mutedUserIds = new Set(mutedPreferences.map((preference) => preference.userId));

    // 5. Loại user đã tắt event và actor để không gửi lại notification do chính họ tạo.
    return users
        .filter((user) => !mutedUserIds.has(user.id))
        .filter((user) => !rule.excludeActor || event.actor.id === null || user.id !== event.actor.id)
        .map((user) => ({
            userId: user.id,
            // Presentation phải dựa trên toàn bộ quyền hiện tại của chính người nhận;
            // permission của event rule chỉ quyết định user có được nhận event hay không.
            viewerPermissions: (user.role?.rolePermissions ?? [])
                .map(({ permission }) => permission.code),
        }));
}
