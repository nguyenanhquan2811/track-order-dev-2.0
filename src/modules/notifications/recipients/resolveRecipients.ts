import { NotificationAudienceType, Prisma } from "@prisma/client";
import type { NotificationEventDraft } from "../types";

interface NotificationRuleForResolution {
    audienceType: NotificationAudienceType;
    excludeActor: boolean;
    requiredPermission: {
        code: string;
    };
}

/**
 * Lấy user ID ứng với một audience nghiệp vụ trong context của order event.
 * Function này chỉ xác định ứng viên; bước kiểm tra active và permission chạy riêng sau đó.
 */
function getAudienceCandidateIds(
    event: NotificationEventDraft,
    audienceType: NotificationAudienceType,
): number[] | null {
    // 1. Trả về null cho audience toàn hệ thống để resolver dùng query không giới hạn ID
    if (audienceType === NotificationAudienceType.ALL_ACTIVE_USERS) {
        return null;
    }

    // 2. Chọn ID theo quan hệ của user với order
    const audienceUserId = {
        [NotificationAudienceType.ORDER_CREATOR]: event.orderCreatorId,
        [NotificationAudienceType.CURRENT_DELIVERY_PERSON]: event.currentDeliveryPersonId,
        [NotificationAudienceType.OLD_DELIVERY_PERSON]: event.oldDeliveryPersonId,
        [NotificationAudienceType.NEW_DELIVERY_PERSON]: event.newDeliveryPersonId,
    }[audienceType];

    return audienceUserId ? [audienceUserId] : [];
}

/**
 * Truy vấn các ứng viên đang active và có permission bắt buộc của rule.
 */
async function filterCandidatesByPermission(
    tx: Prisma.TransactionClient,
    candidateIds: number[] | null,
    permissionCode: string,
): Promise<number[]> {
    // 1. Dừng sớm khi audience quan hệ không có user phù hợp
    if (candidateIds && candidateIds.length === 0) {
        return [];
    }

    // 2. Lọc đồng thời trạng thái active và permission hiện tại từ database
    const users = await tx.user.findMany({
        where: {
            isActive: true,
            ...(candidateIds ? { id: { in: candidateIds } } : {}),
            role: {
                rolePermissions: {
                    some: {
                        permission: { code: permissionCode },
                    },
                },
            },
        },
        select: { id: true },
    });

    return users.map((user) => user.id);
}

/**
 * Hợp nhất recipient từ tất cả rule đang bật của một event.
 * Set bảo đảm một user chỉ nhận một notification dù khớp nhiều audience.
 */
export async function resolveNotificationRecipientIds(
    tx: Prisma.TransactionClient,
    event: NotificationEventDraft,
    rules: NotificationRuleForResolution[],
): Promise<number[]> {
    const recipientIds = new Set<number>();

    // 1. Giải quyết từng rule độc lập để logic audience luôn tường minh
    for (const rule of rules) {
        const candidateIds = getAudienceCandidateIds(event, rule.audienceType);
        const allowedUserIds = await filterCandidatesByPermission(
            tx,
            candidateIds,
            rule.requiredPermission.code,
        );

        // 2. Thêm user đạt permission và áp dụng cấu hình loại người thực hiện
        for (const userId of allowedUserIds) {
            if (rule.excludeActor && userId === event.actor.id) {
                continue;
            }

            recipientIds.add(userId);
        }
    }

    return Array.from(recipientIds);
}
