import { z } from "zod";

// Slug: chỉ cho phép chữ thường, số và dấu gạch ngang
const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const createRoleSchema = z.object({
    name: z.string().min(1, "Tên vai trò không được để trống.").max(80, "Tên vai trò quá dài."),
    slug: z
        .string()
        .min(1, "Mã vai trò không được để trống.")
        .max(80, "Mã vai trò quá dài.")
        .regex(slugRegex, "Mã vai trò chỉ gồm chữ thường, số và dấu gạch ngang."),
    description: z.string().max(255, "Mô tả quá dài.").optional().nullable(),
    permissionIds: z.array(z.coerce.number().int().positive()).default([]),
});

export const updateRolePermissionsSchema = z.object({
    roleId: z.coerce.number().int().positive("Vai trò không hợp lệ."),
    // Danh sách ID permissions mới (replace toàn bộ)
    permissionIds: z.array(z.coerce.number().int().positive()).default([]),
    // Cập nhật tên / mô tả (optional)
    name: z.string().min(1, "Tên vai trò không được để trống.").max(80, "Tên vai trò quá dài.").optional(),
    description: z.string().max(255, "Mô tả quá dài.").optional().nullable(),
});

export const deleteRoleSchema = z.object({
    roleId: z.coerce.number().int().positive("Vai trò không hợp lệ."),
    // force = true: admin đã xác nhận gỡ toàn bộ users trước khi xóa
    force: z.boolean().default(false),
});

export const unassignAllUsersFromRoleSchema = z.object({
    roleId: z.coerce.number().int().positive("Vai trò không hợp lệ."),
});
