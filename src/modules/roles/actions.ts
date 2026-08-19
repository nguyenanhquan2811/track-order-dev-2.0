"use server";

import { requirePermissionV2 } from "@/modules/authz";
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

// ─── Create Role ──────────────────────────────────────────────────────────────

/**
 * Tạo role mới với danh sách permissions.
 * Yêu cầu quyền ROLE.CREATE.
 */
export async function createRoleAction(data: {
    name: string;
    slug: string;
    description?: string | null;
    permissionIds: number[];
}) {
    await requirePermissionV2(PERMISSIONS.ROLE.CREATE);

    const parsed = createRoleSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { name, slug, description, permissionIds } = parsed.data;

    try {
        // Kiểm tra slug trùng
        const existing = await prisma.role.findUnique({ where: { slug } });
        if (existing) {
            return { success: false, error: `Slug "${slug}" đã được sử dụng.` };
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
        return { success: true };
    } catch (err) {
        console.error("createRoleAction error:", err);
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}

// ─── Update Role Permissions ──────────────────────────────────────────────────

/**
 * Cập nhật permissions của một role (replace toàn bộ).
 * Yêu cầu quyền ROLE.UPDATE.
 */
export async function updateRolePermissionsAction(data: {
    roleId: number;
    permissionIds: number[];
    name?: string;
    description?: string | null;
}) {
    const actor = await requirePermissionV2(PERMISSIONS.ROLE.UPDATE);

    const parsed = updateRolePermissionsSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { roleId, permissionIds, name, description } = parsed.data;

    if (actor.roleId === roleId) {
        const retainedPermission = await prisma.permission.findFirst({
            where: { id: { in: permissionIds }, code: PERMISSIONS.ROLE.UPDATE },
            select: { id: true },
        });
        if (!retainedPermission) {
            return { success: false, error: "Không thể tự gỡ quyền cập nhật role đang sử dụng." };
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

            // Đánh dấu yêu cầu refresh session cho tất cả user đang dùng role này
            await tx.user.updateMany({
                where: { roleId },
                data: { sessionRefreshRequestedAt: new Date() },
            });
        });

        revalidatePath("/roles");
        return { success: true };
    } catch (err) {
        console.error("updateRolePermissionsAction error:", err);
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}

// ─── Unassign All Users From Role ─────────────────────────────────────────────

/**
 * Gỡ toàn bộ users khỏi một role (set roleId = null).
 * Dùng trước khi xóa role.
 * Yêu cầu quyền ROLE.DELETE.
 */
export async function unassignAllUsersFromRoleAction(data: { roleId: number }) {
    const actor = await requirePermissionV2(PERMISSIONS.ROLE.DELETE);

    const parsed = unassignAllUsersFromRoleSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { roleId } = parsed.data;
    if (actor.roleId === roleId) {
        return { success: false, error: "Không thể gỡ role đang dùng khỏi chính mình." };
    }

    try {
        const role = await prisma.role.findUnique({ where: { id: roleId }, select: { slug: true } });
        if (!role) return { success: false, error: "Role không tồn tại." };
        if (role.slug === "admin") {
            return { success: false, error: "Không thể gỡ hàng loạt role admin hệ thống." };
        }
        const { count } = await prisma.user.updateMany({
            where: { roleId },
            data: { 
                roleId: null,
                sessionRefreshRequestedAt: new Date()
            },
        });

        revalidatePath("/roles");
        revalidatePath("/users");
        return { success: true, unassignedCount: count };
    } catch (err) {
        console.error("unassignAllUsersFromRoleAction error:", err);
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}

// ─── Delete Role ──────────────────────────────────────────────────────────────

/**
 * Xóa role.
 * Nếu còn users đang dùng role → trả về lỗi (yêu cầu gỡ users trước).
 * Yêu cầu quyền ROLE.DELETE.
 */
export async function deleteRoleAction(data: { roleId: number }) {
    await requirePermissionV2(PERMISSIONS.ROLE.DELETE);

    const parsed = deleteRoleSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { roleId } = parsed.data;

    try {
        const role = await prisma.role.findUnique({ where: { id: roleId }, select: { slug: true } });
        if (!role) return { success: false, error: "Role không tồn tại." };
        if (role.slug === "admin") {
            return { success: false, error: "Không thể xóa role admin hệ thống." };
        }
        // Kiểm tra còn user nào đang dùng role này không
        const userCount = await prisma.user.count({ where: { roleId } });
        if (userCount > 0) {
            return {
                success: false,
                error: `Không thể xóa: Còn ${userCount} người dùng đang được gán role này. Hãy gỡ role khỏi tất cả người dùng trước.`,
                hasUsers: true,
                userCount,
                roleId,
            };
        }

        await prisma.role.delete({ where: { id: roleId } });

        revalidatePath("/roles");
        return { success: true };
    } catch (err: unknown) {
        console.error("deleteRoleAction error:", err);
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
            return {
                success: false,
                error: "Không thể xóa role vì đang có dữ liệu liên quan.",
            };
        }
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}
