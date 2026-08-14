"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import { PERMISSIONS } from "@/permissions/registry";
import { requirePermission } from "@/permissions/server";
import { updateNotificationRulesSchema } from "./schema";

/**
 * Cập nhật trạng thái bật/tắt và permission bắt buộc của notification rules.
 * Audience không nhận từ client vì đây là logic nghiệp vụ do code kiểm soát.
 */
export async function updateNotificationRulesAction(input: unknown) {
    // 1. Kiểm tra quyền ở server, không phụ thuộc việc link settings có hiển thị hay không
    const session = await auth();
    requirePermission(session, PERMISSIONS.ROLE.UPDATE);

    // 2. Validate toàn bộ payload trước khi mở transaction
    const parsed = updateNotificationRulesSchema.safeParse(input);
    if (!parsed.success) {
        return {
            success: false,
            error: parsed.error.issues[0].message,
        };
    }

    const ruleIds = parsed.data.rules.map((rule) => rule.id);
    const permissionIds = Array.from(new Set(
        parsed.data.rules.map((rule) => rule.requiredPermissionId),
    ));

    try {
        // 3. Xác nhận rule và permission đều tồn tại để tránh update một phần
        const [ruleCount, permissionCount] = await Promise.all([
            prisma.notificationRule.count({ where: { id: { in: ruleIds } } }),
            prisma.permission.count({ where: { id: { in: permissionIds } } }),
        ]);

        if (ruleCount !== ruleIds.length || permissionCount !== permissionIds.length) {
            return {
                success: false,
                error: "Notification rule hoặc permission không hợp lệ.",
            };
        }

        // 4. Cập nhật tất cả rule atomically và ghi nhận người chỉnh sửa
        await prisma.$transaction(
            parsed.data.rules.map((rule) => prisma.notificationRule.update({
                where: { id: rule.id },
                data: {
                    enabled: rule.enabled,
                    requiredPermissionId: rule.requiredPermissionId,
                    updatedById: session!.user!.id,
                },
            })),
        );

        // 5. Làm mới server page sau khi lưu thành công
        revalidatePath("/settings/notifications");

        return { success: true };
    } catch (error) {
        console.error("updateNotificationRulesAction error:", error);
        return {
            success: false,
            error: "Không thể cập nhật cài đặt thông báo. Vui lòng thử lại.",
        };
    }
}
