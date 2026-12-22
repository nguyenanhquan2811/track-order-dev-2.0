import { Prisma } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";
import { isHardProductionAudience, NOTIFICATION_EVENT_CODES as E } from "../catalog";
import type { OrderNotificationDraft } from "../events/productionEvents";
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
    event: OrderNotificationDraft,
    rule: NotificationRuleForResolution | null,
): Promise<ResolvedNotificationRecipient[]> {
    if (!rule) return [];

    // Old NO_STOCK rules may still contain UPDATE_INFOR. Configurable permission
    // requirements neither widen nor replace the two hard business audiences.
    const permissionCodes = rule.permissionRequirements.map(({ permission }) => permission.code);
    if (!isHardProductionAudience(event.eventCode) && permissionCodes.length === 0) return [];
    const roleFilter: Prisma.RoleWhereInput = event.eventCode === E.ORDER_STATUS_NO_STOCK
        ? { slug: "sales" }
        : event.eventCode === E.ORDER_PRODUCTION_CUT_ORDER_CREATED
            ? { slug: "procurement", rolePermissions: { some: { permission: { code: PERMISSIONS.PRODUCTION.START_PULLING } } } }
            : event.eventCode === E.ORDER_PRODUCTION_CUT_ORDER_CUTTING
                ? { slug: "coordinator", rolePermissions: { some: { permission: { code: PERMISSIONS.PRODUCTION.START_CUTTING } } } }
                : { rolePermissions: { some: { permission: { code: { in: permissionCodes } } } } };

    // 2. Lấy candidate bằng một query set-based; audience scope được đánh giá bằng
    // authorization kernel dùng chung để không nhân bản logic ALL/RELATED/UNASSIGNED.
    const candidates = await tx.user.findMany({
        where: {
            isActive: true,
            ...(event.eventCode === E.ORDER_STATUS_NO_STOCK ? { id: event.orderCreatorId } : {}),
            role: roleFilter,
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
    if (users.length === 0) return [];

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
