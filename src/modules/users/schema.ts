import { z } from "zod";

// sua thong tin user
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

// bat/tat active cua user
export const toggleActiveSchema = z.object({
    userId: z.coerce.number().int().positive("userId không hợp lệ"),
});

// xoa user
export const deleteUserSchema = z.object({
    userId: z.coerce.number().int().positive("userId không hợp lệ"),
});

// tao user moi
export const createUserSchema = z.object({
    name: z.string().min(1, "Tên không được để trống").max(100),
    phone_number: z
        .string()
        .min(9, "Số điện thoại không hợp lệ")
        .max(15, "Số điện thoại không hợp lệ"),
    password: z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự").max(100),
    roleId: z.coerce.number().int().positive().nullable().optional(),
});

// assign role
// export const assignRoleSchema = z.object({
//     userId: z.coerce.number().int().positive("userId không hợp lệ"),
//     roleId: z.coerce.number().int().positive("roleId không hợp lệ").nullable().optional(),
// });


// // reset password
// export const resetPasswordSchema = z.object({
//     userId: z.coerce.number().int().positive("userId không hợp lệ"),
//     password: z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự").max(100),
//     confirmPassword: z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự").max(100),
// }).refine((data) => data.password === data.confirmPassword, {
//     message: "Mật khẩu không khớp",
//     path: ["confirmPassword"],
// });