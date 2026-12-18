import "server-only";

import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { passwordSchema } from "./passwordSchema";

const PublicRegistrationSchema = z.object({
  name: z.string().trim().min(1, "Vui lòng nhập họ và tên.").max(100),
  phone: z.string().trim().regex(/^0[35789][0-9]{8}$/, "Số điện thoại không đúng định dạng."),
  password: passwordSchema,
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  path: ["confirmPassword"],
  message: "Mật khẩu xác nhận không khớp.",
});

export async function registerInactiveUser(input: unknown) {
  const parsed = PublicRegistrationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Thông tin đăng ký không hợp lệ.",
    };
  }

  const { name, phone, password } = parsed.data;
  const normalizedName = name
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");

  const existingUser = await prisma.user.findUnique({
    where: { phone_number: phone },
    select: { id: true },
  });
  if (existingUser) return { success: false as const, error: "Số điện thoại đã được sử dụng." };

  try {
    await prisma.user.create({
      data: {
        name: normalizedName,
        phone_number: phone,
        password: await bcrypt.hash(password, 12),
        isActive: false,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false as const, error: "Số điện thoại đã được sử dụng." };
    }
    logger.error("Không thể tạo tài khoản chờ kích hoạt", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return { success: false as const, error: "Không thể đăng ký. Vui lòng thử lại." };
  }

  return {
    success: true as const,
    error: null,
    message: "Đăng ký thành công. Chờ quản trị viên kích hoạt tài khoản.",
  };
}
