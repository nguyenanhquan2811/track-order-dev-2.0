import "server-only";

import { prisma } from "@/infrastructure/db";
import { UserWithRole, RoleOption } from "./types";
import type { Prisma } from "@prisma/client";
import type { Actor } from "@/modules/authz/domain/actor";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

function assertCanViewUsers(actor: Actor): void {
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.USER.LIST_VIEW, undefined).allowed) {
        throw new Error("Bạn không có quyền xem danh sách người dùng.");
    }
}

/**
 * Lấy danh sách tất cả users, kèm role, có thể tìm kiếm theo tên/SĐT.
 */
export async function getUsers(actor: Actor, search?: string): Promise<UserWithRole[]> {
    assertCanViewUsers(actor);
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
export async function getAllRolesForSelect(actor: Actor): Promise<RoleOption[]> {
    assertCanViewUsers(actor);
    return await prisma.role.findMany({
        select: { id: true, name: true, slug: true },
        orderBy: { name: "asc" },
    });
}

/** Số admin đang hoạt động phải lấy trên toàn bộ dữ liệu, không phụ thuộc bộ lọc UI. */
export async function getActiveAdminCount(actor: Actor): Promise<number> {
    assertCanViewUsers(actor);
    return prisma.user.count({ where: { isActive: true, role: { slug: "admin" } } });
}
