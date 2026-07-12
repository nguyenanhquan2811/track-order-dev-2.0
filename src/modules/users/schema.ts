import { z } from "zod";

export const editUserDetailsSchema = z.object({
    userId: z.coerce.number().int().positive("userId không hợp lệ"),
    name: z.string().min(1, "Tên không được để trống").max(100).optional(),
    phone_number: z
        .string()
        .min(9, "Số điện thoại không hợp lệ")
        .max(11, "Số điện thoại không hợp lệ").optional(),
    password: z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự").max(100).optional(),
    roleId: z.coerce.number().int().positive("roleId không hợp lệ").nullable().optional(),
});

export const toggleActiveSchema = z.object({
    userId: z.coerce.number().int().positive("userId không hợp lệ"),
});

export const deleteUserSchema = z.object({
    userId: z.coerce.number().int().positive("userId không hợp lệ"),
});

export const createUserSchema = z.object({
    name: z.string().min(1, "Tên không được để trống").max(100),
    phone_number: z
        .string()
        .min(9, "Số điện thoại không hợp lệ")
        .max(15, "Số điện thoại không hợp lệ"),
    password: z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự").max(100),
    roleId: z.coerce.number().int().positive().nullable().optional(),
});
