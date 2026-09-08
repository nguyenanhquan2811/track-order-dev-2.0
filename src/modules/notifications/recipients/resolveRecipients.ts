import { Prisma } from "@prisma/client";
import type { NotificationEventDraft } from "../types";
import { canReceiveNotificationEvent } from "./audiencePolicy";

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
 * User active có ít nhất một permission trong rule và nằm trong audience scope
 * của event sẽ nhận. Preference cá nhân và excludeActor được áp dụng sau cùng.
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

    // 2. Lấy candidate bằng một query set-based; audience scope được đánh giá bằng
    // authorization kernel dùng chung để không nhân bản logic ALL/RELATED/UNASSIGNED.
    const candidates = await tx.user.findMany({
        where: {
            isActive: true,
            role: {
                rolePermissions: {
                    some: { permission: { code: { in: permissionCodes } } },
                },
            },
        },
        select: {
            id: true,
            isActive: true,
            role: {
                select: {
                    slug: true,
                    rolePermissions: {
                        select: {
                            permission: { select: { code: true } },
                        },
                    },
                },
            },
        },
    });

    const users = candidates
        .map((user) => ({
            ...user,
            permissions: (user.role?.rolePermissions ?? [])
                .map(({ permission }) => permission.code),
        }))
        .filter((user) => canReceiveNotificationEvent({
            id: user.id,
            isActive: user.isActive,
            roleSlug: user.role?.slug ?? null,
            permissions: user.permissions,
        }, event, permissionCodes));

    // 3. User có thể tự tắt event được phép nhận; không có preference nghĩa là bật mặc định.
    const mutedPreferences = await tx.userNotificationPreference.findMany({
        where: {
            eventCode: event.eventCode,
            enabled: false,
            userId: { in: users.map((user) => user.id) },
        },
        select: { userId: true },
    });
    const mutedUserIds = new Set(mutedPreferences.map((preference) => preference.userId));

    // 4. Loại user đã tắt event và actor để không gửi lại notification do chính họ tạo.
    return users
        .filter((user) => !mutedUserIds.has(user.id))
        .filter((user) => !rule.excludeActor || event.actor.id === null || user.id !== event.actor.id)
        .map((user) => ({
            userId: user.id,
            // Presentation phải dựa trên toàn bộ quyền hiện tại của chính người nhận;
            // permission của event rule chỉ quyết định user có được nhận event hay không.
            viewerPermissions: user.permissions,
        }));
}
