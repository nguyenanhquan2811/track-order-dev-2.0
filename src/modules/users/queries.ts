import { prisma } from "@/infrastructure/db";
import { UserWithRole, RoleOption } from "./types";
import type { Prisma } from "@prisma/client";

/**
 * Lấy danh sách tất cả users, kèm role, có thể tìm kiếm theo tên/SĐT.
 */
export async function getUsers(search?: string): Promise<UserWithRole[]> {
    const whereClause: Prisma.UserWhereInput = {};

    if (search && search.trim() !== "") {
        const s = search.trim();
        whereClause.OR = [
            { name: { contains: s, mode: "insensitive" } },
            { phone_number: { contains: s, mode: "insensitive" } },
        ];
    }

    return await prisma.user.findMany({
        where: whereClause,
        select: {
            id: true,
            name: true,
            phone_number: true,
            isActive: true,
            createdAt: true,
            role: {
                select: {
                    id: true,
                    name: true,
                    slug: true,
                },
            },
        },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });
}

/**
 * Lấy danh sách tất cả roles (để dùng trong dropdown gán role cho user).
 */
export async function getAllRolesForSelect(): Promise<RoleOption[]> {
    return await prisma.role.findMany({
        select: { id: true, name: true, slug: true },
        orderBy: { name: "asc" },
    });
}
