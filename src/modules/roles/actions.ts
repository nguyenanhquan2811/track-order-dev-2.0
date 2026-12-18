"use server";

import { requireActor, requireBusinessActionV1 } from "@/modules/authz";
import { prisma } from "@/infrastructure/db";
import { PERMISSIONS } from "@/permissions/registry";
import { revalidatePath } from "next/cache";
import {
    createRoleSchema,
    updateRolePermissionsSchema,
    deleteRoleSchema,
    unassignAllUsersFromRoleSchema,
} from "./schema";
import { Prisma } from "@prisma/client";
import { logger } from "@/infrastructure/logger";
import { withSuccessMessage } from "@/shared/types/actionResult";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

// ─── Create Role ──────────────────────────────────────────────────────────────

/**
 * Tạo role mới với danh sách permissions.
 * Yêu cầu quyền ROLE.CREATE.
 */
async function createRole(data: {
    name: string;
    slug: string;
    description?: string | null;
    permissionIds: number[];
}) {
    await requireBusinessActionV1(BUSINESS_ACTIONS.ROLE.CREATE, undefined);

    const parsed = createRoleSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: "Thông tin vai trò chưa hợp lệ." };
    }

    const { name, slug, description, permissionIds } = parsed.data;

    try {
        // Kiểm tra slug trùng
        const existing = await prisma.role.findUnique({ where: { slug } });
        if (existing) {
            return { success: false, error: `Mã vai trò “${slug}” đã được sử dụng.` };
        }

        await prisma.$transaction(async (tx) => {
            const role = await tx.role.create({
                data: { name, slug, description: description ?? null },
            });

            if (permissionIds.length > 0) {
                await tx.rolePermission.createMany({
                    data: permissionIds.map((permId) => ({
                        roleId: role.id,
                        permissionId: permId,
                    })),
                    skipDuplicates: true,
                });
            }
        });

        revalidatePath("/roles");
        return { success: true as const };
    } catch (err) {
        logger.error("Không thể tạo vai trò", { errorType: err instanceof Error ? err.name : "UnknownError" });
        return { success: false, error: "Không thể tạo vai trò. Vui lòng thử lại." };
    }
}

// ─── Update Role Permissions ──────────────────────────────────────────────────

/**
 * Cập nhật permissions của một role (replace toàn bộ).
 * Yêu cầu quyền ROLE.UPDATE.
 */
async function updateRolePermissions(data: {
    roleId: number;
    permissionIds: number[];
    name?: string;
    description?: string | null;
}) {
    const actor = await requireActor();

    const parsed = updateRolePermissionsSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: "Thông tin vai trò chưa hợp lệ." };
    }

    const { roleId, permissionIds, name, description } = parsed.data;

    const targetRole = await prisma.role.findUnique({ where: { id: roleId }, select: { slug: true } });
    if (!targetRole) return { success: false, error: "Vai trò không tồn tại." };
    if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ROLE.UPDATE, { targetRoleSlug: targetRole.slug, isActorsRole: actor.roleId === roleId }).allowed) {
        return { success: false, error: "Không thể chỉnh sửa vai trò quản trị hệ thống." };
    }

    if (actor.roleId === roleId) {
        const retainedPermission = await prisma.permission.findFirst({
            where: { id: { in: permissionIds }, code: PERMISSIONS.ROLE.UPDATE },
            select: { id: true },
        });
        if (!retainedPermission) {
            return { success: false, error: "Bạn không thể tự gỡ quyền quản lý vai trò." };
        }
    }

    try {
        await prisma.$transaction(async (tx) => {
            // Cập nhật tên / mô tả nếu có
            if (name !== undefined || description !== undefined) {
                await tx.role.update({
                    where: { id: roleId },
                    data: {
                        ...(name !== undefined ? { name } : {}),
                        ...(description !== undefined ? { description } : {}),
                    },
                });
            }

            // Xóa toàn bộ permissions cũ rồi insert lại
            await tx.rolePermission.deleteMany({ where: { roleId } });

            if (permissionIds.length > 0) {
                await tx.rolePermission.createMany({
                    data: permissionIds.map((permId) => ({
                        roleId,
                        permissionId: permId,
                    })),
                    skipDuplicates: true,
                });
            }

            // Đánh dấu claims RBAC đã cũ. JWT sẽ tự đồng bộ và rotate mà không
            // bắt người dùng đăng nhập lại.
            await tx.user.updateMany({
                where: { roleId },
                data: {
                    authorizationVersion: { increment: 1 },
                },
            });
        });

        revalidatePath("/roles");
        return { success: true as const };
    } catch (err) {
        logger.error("Không thể cập nhật vai trò", { errorType: err instanceof Error ? err.name : "UnknownError" });
        return { success: false, error: "Không thể cập nhật vai trò. Vui lòng thử lại." };
    }
}

// ─── Unassign All Users From Role ─────────────────────────────────────────────

/**
 * Gỡ toàn bộ users khỏi một role (set roleId = null).
 * Dùng trước khi xóa role.
 * Yêu cầu quyền ROLE.DELETE.
 */
async function unassignAllUsersFromRole(data: { roleId: number }) {
    const actor = await requireActor();

    const parsed = unassignAllUsersFromRoleSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: "Vai trò không hợp lệ." };
    }

    const { roleId } = parsed.data;
    if (actor.roleId === roleId) {
        return { success: false, error: "Bạn không thể tự gỡ vai trò đang sử dụng." };
    }

    try {
        const result = await prisma.$transaction(async (tx) => {
            const role = await tx.role.findUnique({ where: { id: roleId }, select: { slug: true } });
            if (!role) return { success: false as const, error: "Vai trò không tồn tại." };
            const assignedActiveUserCount = await tx.user.count({ where: { roleId, isActive: true } });
            if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ROLE.USERS_UNASSIGN_ALL, {
                targetRoleSlug: role.slug,
                isActorsRole: actor.roleId === roleId,
                assignedActiveUserCount,
            }).allowed) {
                return {
                    success: false as const,
                    error: assignedActiveUserCount > 0
                        ? `Không thể gỡ vai trò: còn ${assignedActiveUserCount} người dùng đang hoạt động.`
                        : "Không thể gỡ vai trò quản trị hệ thống.",
                };
            }
            const { count } = await tx.user.updateMany({
                where: { roleId, isActive: false },
                data: {
                    roleId: null,
                    authorizationVersion: { increment: 1 },
                },
            });
            return { success: true as const, unassignedCount: count };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        if (!result.success) return result;

        revalidatePath("/roles");
        revalidatePath("/users");
        return result;
    } catch (err) {
        logger.error("Không thể gỡ vai trò khỏi người dùng", { errorType: err instanceof Error ? err.name : "UnknownError" });
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
            return { success: false, error: "Dữ liệu vai trò vừa thay đổi. Vui lòng thử lại." };
        }
        return { success: false, error: "Không thể gỡ vai trò. Vui lòng thử lại." };
    }
}

// ─── Delete Role ──────────────────────────────────────────────────────────────

/**
 * Xóa role.
 * Nếu còn users đang dùng role → trả về lỗi (yêu cầu gỡ users trước).
 * Yêu cầu quyền ROLE.DELETE.
 */
async function deleteRole(data: { roleId: number }) {
    const actor = await requireActor();

    const parsed = deleteRoleSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: "Vai trò không hợp lệ." };
    }

    const { roleId } = parsed.data;

    try {
        const role = await prisma.role.findUnique({ where: { id: roleId }, select: { slug: true } });
        if (!role) return { success: false, error: "Vai trò không tồn tại." };
        if (role.slug === "admin") {
            return { success: false, error: "Không thể xóa vai trò quản trị hệ thống." };
        }
        // Kiểm tra còn user nào đang dùng role này không
        const userCount = await prisma.user.count({ where: { roleId } });
        if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.ROLE.DELETE, { targetRoleSlug: role.slug, isActorsRole: actor.roleId === roleId, assignedUserCount: userCount }).allowed) {
            return { success: false, error: "Không thể xóa vai trò này." };
        }
        if (userCount > 0) {
            return {
                success: false,
                error: `Vai trò đang được gán cho ${userCount} người dùng. Hãy gỡ vai trò trước.`,
                hasUsers: true,
                userCount,
                roleId,
            };
        }

        await prisma.role.delete({ where: { id: roleId } });

        revalidatePath("/roles");
        return { success: true as const };
    } catch (err: unknown) {
        logger.error("Không thể xóa vai trò", { errorType: err instanceof Error ? err.name : "UnknownError" });
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
            return {
                success: false,
                error: "Vai trò đang liên kết với dữ liệu khác nên chưa thể xóa.",
            };
        }
        return { success: false, error: "Không thể xóa vai trò. Vui lòng thử lại." };
    }
}

async function runRoleAction<T extends { success: boolean }>(
    action: () => Promise<T>,
    successMessage: string,
) {
    try {
        return withSuccessMessage(await action(), successMessage);
    } catch {
        return { success: false, error: "Không thể hoàn tất thao tác. Vui lòng thử lại." };
    }
}

export async function createRoleAction(data: Parameters<typeof createRole>[0]) {
    return runRoleAction(() => createRole(data), "Tạo vai trò thành công.");
}

export async function updateRolePermissionsAction(data: Parameters<typeof updateRolePermissions>[0]) {
    return runRoleAction(() => updateRolePermissions(data), "Cập nhật vai trò thành công.");
}

export async function unassignAllUsersFromRoleAction(data: Parameters<typeof unassignAllUsersFromRole>[0]) {
    return runRoleAction(() => unassignAllUsersFromRole(data), "Gỡ vai trò khỏi người dùng thành công.");
}

export async function deleteRoleAction(data: Parameters<typeof deleteRole>[0]) {
    return runRoleAction(() => deleteRole(data), "Xóa vai trò thành công.");
}
