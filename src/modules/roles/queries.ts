import { prisma } from "@/infrastructure/db";
import { RoleWithDetails, PermissionItem, PermissionsByGroup } from "./types";

/**
 * Lấy tất cả roles kèm số users và danh sách permissions đã gán.
 */
export async function getRoles(): Promise<RoleWithDetails[]> {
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
export async function getAllPermissions(): Promise<PermissionItem[]> {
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
