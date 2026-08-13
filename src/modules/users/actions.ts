"use server";

import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import {
    editUserDetailsSchema,
    toggleActiveSchema,
    deleteUserSchema,
    createUserSchema,
} from "./schema";



/**
 * Admin edit thông tin user.
 * Yêu cầu quyền USER.UPDATE.
 */
export async function editUserDetailsAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.USER.UPDATE);

    // 1. Xác định vai trò từ form (chỉ xuất hiện khi user không phải admin)
    const submittedRoleId = formData.get("roleId") as string;

    // 2. Xác định vai trò của user được update 
    let finalRoleId: string | null;

    if (submittedRoleId === "" || submittedRoleId === null) {
        // check data role in db 
        const user = await prisma.user.findUnique({
            where: { id: Number(formData.get("userId")) },
            select: { roleId: true },
        });

        if (user?.roleId === 1) {
            // nếu là admin thì roleId vẫn là 1
            finalRoleId = "1";
        } else {
            // nếu không phải admin thì roleId = null
            finalRoleId = null;
        }
    } else {
        // Nếu không phải admin thì lấy từ form submit
        finalRoleId = submittedRoleId;
    }

    // Lấy password từ form
    const passwordRaw = formData.get("password");

    // Validate Form
    const parsed = editUserDetailsSchema.safeParse({
        userId: formData.get("userId"),
        name: formData.get("name"),
        phone_number: formData.get("phone_number"),
        password: passwordRaw === "" ? undefined : passwordRaw,
        roleId: finalRoleId,
    });
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    // Extract Data
    const { userId, name, phone_number, password, roleId } = parsed.data;

    try {
        // Create Data
        const dataToUpdate: any = { 
            name, 
            phone_number, 
            roleId, 
            sessionRefreshRequestedAt: new Date() 
        };
        if (password) {
            dataToUpdate.password = await bcrypt.hash(password, 12);
        }

        // Update Data
        await prisma.user.update({
            where: { id: userId },
            data: dataToUpdate,
        });

        revalidatePath("/users");
        return { success: true };
    } catch (err) {
        console.error("editUserDetailsAction error:", err);
        return { success: false, error: "Lỗi hệ thống. Vui lòng thử lại." };
    }
}



// ─── Toggle Active ────────────────────────────────────────────────────────────

/**
 * Bật/tắt trạng thái isActive của user.
 * Yêu cầu quyền USER.UPDATE.
 */
export async function toggleUserActiveAction(formData: FormData) {
    const session = await auth();
    requirePermission(session, PERMISSIONS.USER.UPDATE);

    // Parse Form sau khi đã kiểm tra quyền
    const parsed = toggleActiveSchema.safeParse({
        userId: formData.get("userId"),
    });
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0].message };
    }

    // Extract Data
    const { userId } = parsed.data;

    // Không cho phép tự vô hiệu hóa tài khoản của chính mình
    if (session?.user.id === userId) {
        return { error: "Không thể tự vô hiệu hóa tài khoản của chính mình." };
    }

    // Try to update user status
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { isActive: true },
        });
        if (!user) {
            return { success: false, error: "Không tìm thấy người dùng." };
        }

        // Update Data
        await prisma.user.update({
            where: { id: userId },
            data: { 
                isActive: !user.isActive,
                sessionRefreshRequestedAt: new Date() 
            },
        });

        revalidatePath("/users");
        return { success: true };
    } catch (err) {
        console.error("toggleUserActiveAction error:", err);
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
