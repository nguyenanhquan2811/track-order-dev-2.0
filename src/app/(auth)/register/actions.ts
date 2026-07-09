"use server";

import { prisma } from "@/infrastructure/db";
import bcrypt from "bcryptjs";

export async function registerAction(prevState: any, formData: FormData) {
    try {
        const name = formData.get("name")?.toString().trim().split(' ').map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
        const phone = formData.get("phone")?.toString().trim();
        const password = formData.get("password")?.toString();
        const confirmPassword = formData.get("confirmPassword")?.toString();
        // const roleId = parseInt(formData.get("roleId")?.toString() || "0", 10);

        if (!name || !phone || !password || !confirmPassword) { //|| !roleId
            return { error: "Vui lòng điền đầy đủ thông tin." };
        }

        if (password !== confirmPassword) {
            return { error: "Mật khẩu xác nhận không khớp." };
        }

        if (password.length < 6) {
            return { error: "Mật khẩu phải có ít nhất 6 ký tự." };
        }

        // KIỂM TRA SỐ ĐIỆN THOẠI ĐÚNG ĐỊNH DẠNG VIỆT NAM
        const phoneRegex = /^(0[3|5|7|8|9])+([0-9]{8})$/;

        if (!phoneRegex.test(phone)) {
            return { error: "Số điện thoại không đúng định dạng." };
        }

        // Kiểm tra số điện thoại đã tồn tại
        const existingUser = await prisma.user.findUnique({
            where: { phone_number: phone },
        });

        if (existingUser) {
            return { error: "Số điện thoại đã được sử dụng." };
        }

        // Kiểm tra role tồn tại
        // const role = await prisma.role.findUnique({
        //     where: { id: roleId },
        // });

        // if (!role) {
        //     return { error: "Vai trò không hợp lệ." };
        // }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 12); // không thay đổi số vòng hash!

        // Tạo user mới
        await prisma.user.create({
            data: {
                name,
                phone_number: phone,
                password: hashedPassword,
                isActive: false,
            },
        });

        return { success: "Đăng ký thành công. Vui lòng đăng nhập." };
    } catch (error) {
        console.error("Register error:", error);
        return { error: "Đã xảy ra lỗi. Vui lòng thử lại sau." };
    }
}
