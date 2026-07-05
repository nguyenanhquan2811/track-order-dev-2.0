import { z } from "zod";

// Slug: chỉ cho phép chữ thường, số và dấu gạch ngang
const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const createRoleSchema = z.object({
    name: z.string().min(1, "Tên role không được để trống").max(80),
    slug: z
        .string()
        .min(1, "Slug không được để trống")
        .max(80)
        .regex(slugRegex, "Slug chỉ được dùng chữ thường, số và dấu gạch ngang"),
    description: z.string().max(255).optional().nullable(),
    permissionIds: z.array(z.coerce.number().int().positive()).default([]),
});

export const updateRolePermissionsSchema = z.object({
    roleId: z.coerce.number().int().positive("roleId không hợp lệ"),
    // Danh sách ID permissions mới (replace toàn bộ)
    permissionIds: z.array(z.coerce.number().int().positive()).default([]),
    // Cập nhật tên / mô tả (optional)
    name: z.string().min(1).max(80).optional(),
    description: z.string().max(255).optional().nullable(),
});

export const deleteRoleSchema = z.object({
    roleId: z.coerce.number().int().positive("roleId không hợp lệ"),
    // force = true: admin đã xác nhận gỡ toàn bộ users trước khi xóa
    force: z.boolean().default(false),
});

export const unassignAllUsersFromRoleSchema = z.object({
    roleId: z.coerce.number().int().positive("roleId không hợp lệ"),
});
