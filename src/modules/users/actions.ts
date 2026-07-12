"use server";

import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import {
    toggleActiveSchema,
    deleteUserSchema,
    createUserSchema,
    editUserDetailsSchema,
} from "./schema";

// ─── Toggle Active ────────────────────────────────────────────────────────────

/**
 * Bật/tắt trạng thái isActive của user.
 * Yêu cầu quyền USER.UPDATE.
 */
export async function toggleUserActiveAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.USER.UPDATE);

    const parsed = toggleActiveSchema.safeParse({
        userId: formData.get("userId"),
    });
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { userId } = parsed.data;

    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { isActive: true },
        });
        if (!user) {
            return { success: false, error: "Không tìm thấy người dùng." };
        }

        await prisma.user.update({
            where: { id: userId },
            data: { isActive: !user.isActive },
        });

        revalidatePath("/users");
        return { success: true };
    } catch (err) {
        console.error("toggleUserActiveAction error:", err);
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}

// ─── Assign Role ──────────────────────────────────────────────────────────────

/**
 * Gán hoặc gỡ role khỏi user.
 * Yêu cầu quyền USER.UPDATE.
 */
// export async function assignRoleAction(formData: FormData) {
//     const session = await auth();
//     requirePermission(session, PERMISSIONS.USER.UPDATE);

//     const rawRoleId = formData.get("roleId");
//     const parsed = assignRoleSchema.safeParse({
//         userId: formData.get("userId"),
//         roleId: rawRoleId === "" || rawRoleId === "null" ? null : rawRoleId,
//     });
//     if (!parsed.success) {
//         return { success: false, error: parsed.error.issues[0].message };
//     }

//     const { userId, roleId } = parsed.data;

//     try {
//         await prisma.user.update({
//             where: { id: userId },
//             data: { roleId: roleId ?? null },
//         });

//         revalidatePath("/users");
//         return { success: true };
//     } catch (err) {
//         console.error("assignRoleAction error:", err);
//         return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
//     }
// }

// ─── Reset Password ───────────────────────────────────────────────────────────

/**
 * Admin tự nhập mật khẩu mới cho user.
 * Yêu cầu quyền USER.RESET_PASSWORD.
 */
export async function editUserDetailsAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.USER.UPDATE);

    const parsed = editUserDetailsSchema.safeParse({
        userId: formData.get("userId"),
        name: formData.get("name"),
        phone_number: formData.get("phone_number"),
        password: formData.get("password"),
        roleId: formData.get("roleId"),
    });
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { userId, name, phone_number, password, roleId } = parsed.data;

    try {
        await prisma.user.update({
            where: { id: userId },
            data: { name, phone_number, password, roleId },
        });

        revalidatePath("/users");
        return { success: true };
    } catch (err) {
        console.error("editUserDetailsAction error:", err);
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}

// ─── Delete User ──────────────────────────────────────────────────────────────

/**
 * Xóa user khỏi hệ thống.
 * Yêu cầu quyền USER.DELETE.
 */
export async function deleteUserAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.USER.DELETE);

    const parsed = deleteUserSchema.safeParse({
        userId: formData.get("userId"),
    });
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { userId } = parsed.data;

    // Không cho phép tự xóa chính mình
    if (session?.user?.id === userId) {
        return { success: false, error: "Không thể tự xóa tài khoản đang đăng nhập." };
    }

    try {
        await prisma.user.delete({ where: { id: userId } });
        revalidatePath("/users");
        return { success: true };
    } catch (err: any) {
        console.error("deleteUserAction error:", err);
        // Prisma: FK Restrict violation (user đang là createdBy của orders)
        if (err?.code === "P2003") {
            return {
                success: false,
                error:
                    "Không thể xóa: User này đang liên kết với dữ liệu đơn hàng trong hệ thống.",
            };
        }
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}

// ─── Create User ──────────────────────────────────────────────────────────────

/**
 * Admin tạo user mới.
 * Yêu cầu quyền USER.UPDATE (dùng lại permission cập nhật vì không có CREATE riêng).
 */
export async function createUserAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.USER.UPDATE);

    const rawRoleId = formData.get("roleId");
    const parsed = createUserSchema.safeParse({
        name: formData.get("name"),
        phone_number: formData.get("phone_number"),
        password: formData.get("password"),
        roleId: rawRoleId === "" || rawRoleId === "null" ? null : rawRoleId,
    });
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    const { name, phone_number, password, roleId } = parsed.data;

    try {
        // Kiểm tra trùng SĐT
        const existing = await prisma.user.findUnique({
            where: { phone_number },
        });
        if (existing) {
            return { success: false, error: "Số điện thoại đã được sử dụng." };
        }

        const hashed = await bcrypt.hash(password, 12);
        await prisma.user.create({
            data: {
                name,
                phone_number,
                password: hashed,
                isActive: false,
                roleId: roleId ?? null,
            },
        });

        revalidatePath("/users");
        return { success: true };
    } catch (err) {
        console.error("createUserAction error:", err);
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}
