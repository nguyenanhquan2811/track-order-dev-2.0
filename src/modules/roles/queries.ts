import "server-only";

import { prisma } from "@/infrastructure/db";
import { RoleWithDetails, PermissionItem, PermissionsByGroup } from "./types";
import type { Actor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

function assertCanViewRoles(actor: Actor): void {
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ROLE.LIST_VIEW, undefined).allowed) {
        throw new Error("Bạn không có quyền xem danh sách vai trò.");
    }
}

/**
 * Lấy tất cả roles kèm số users và danh sách permissions đã gán.
 */
export async function getRoles(actor: Actor): Promise<RoleWithDetails[]> {
    assertCanViewRoles(actor);
    return await prisma.role.findMany({
        include: {
            _count: {
                select: { users: true },
            },
            rolePermissions: {
                include: {
                    permission: true,
                },
                orderBy: {
                    permission: {
                        group: "asc",
                    },
                },
            },
        },
        orderBy: { name: "asc" },
    });
}

/**
 * Lấy toàn bộ permissions từ DB, trả về dạng flat list.
 */
export async function getAllPermissions(actor: Actor): Promise<PermissionItem[]> {
    assertCanViewRoles(actor);
    return await prisma.permission.findMany({
        orderBy: [{ group: "asc" }, { code: "asc" }],
    });
}

/**
 * Group permissions theo `group` field — tiện dùng trong checkbox UI.
 */
export function groupPermissions(permissions: PermissionItem[]): PermissionsByGroup {
    return permissions.reduce<PermissionsByGroup>((acc, perm) => {
        if (!acc[perm.group]) acc[perm.group] = [];
        acc[perm.group].push(perm);
        return acc;
    }, {});
}
