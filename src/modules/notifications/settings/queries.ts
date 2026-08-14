import { prisma } from "@/infrastructure/db";
import { NOTIFICATION_EVENT_CATALOG } from "../catalog";

export const NOTIFICATION_AUDIENCE_LABELS = {
    ALL_ACTIVE_USERS: "Tất cả người dùng đang hoạt động",
    ORDER_CREATOR: "Người tạo đơn",
    CURRENT_DELIVERY_PERSON: "Người giao hàng hiện tại",
    OLD_DELIVERY_PERSON: "Người giao hàng cũ",
    NEW_DELIVERY_PERSON: "Người giao hàng mới",
} as const;

/**
 * Lấy catalog event và ghép với các rule đang lưu trong database cho trang settings.
 */
export async function getNotificationSettings() {
    // 1. Lấy toàn bộ rule và permission có thể chọn song song
    const [rules, permissions] = await Promise.all([
        prisma.notificationRule.findMany({
            include: {
                requiredPermission: {
                    select: {
                        id: true,
                        code: true,
                        description: true,
                    },
                },
            },
            orderBy: [{ eventCode: "asc" }, { id: "asc" }],
        }),
        prisma.permission.findMany({
            select: {
                id: true,
                code: true,
                description: true,
                group: true,
            },
            orderBy: [{ group: "asc" }, { code: "asc" }],
        }),
    ]);

    // 2. Ghép rule vào catalog để UI hiển thị event theo nhóm nghiệp vụ ổn định
    const events = NOTIFICATION_EVENT_CATALOG.map((catalogItem) => ({
        ...catalogItem,
        rules: rules
            .filter((rule) => rule.eventCode === catalogItem.code)
            .map((rule) => ({
                id: rule.id,
                audienceType: rule.audienceType,
                audienceLabel: NOTIFICATION_AUDIENCE_LABELS[rule.audienceType],
                requiredPermissionId: rule.requiredPermissionId,
                requiredPermission: rule.requiredPermission,
                enabled: rule.enabled,
                excludeActor: rule.excludeActor,
            })),
    }));

    return { events, permissions };
}

export type NotificationSettingsData = Awaited<ReturnType<typeof getNotificationSettings>>;
