import "server-only";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { Prisma } from "@prisma/client";
import { passwordSchema } from "../passwordSchema";

const CreateUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().regex(/^0[35789][0-9]{8}$/, "Số điện thoại không đúng định dạng."),
  password: passwordSchema,
  roleId: z.number().int().positive().nullable().optional(),
});

export async function createUserCommand(input: unknown) {
  const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.USER.CREATE, undefined);
  const data = CreateUserSchema.parse(input);
  const existing = await prisma.user.findUnique({ where: { phone_number: data.phone }, select: { id: true } });
  if (existing) return { success: false as const, error: "Số điện thoại đã được sử dụng." };

  if (data.roleId) {
    const role = await prisma.role.findUnique({ where: { id: data.roleId }, select: { id: true, slug: true } });
    if (!role) return { success: false as const, error: "Vai trò không tồn tại." };
    if (role.slug === "admin" && actor.roleSlug !== "admin") {
      return { success: false as const, error: "Chỉ quản trị viên được tạo tài khoản quản trị." };
    }
  }

  try {
    await prisma.user.create({
      data: {
        name: data.name,
        phone_number: data.phone,
        password: await bcrypt.hash(data.password, 12),
        roleId: data.roleId ?? null,
        isActive: false,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false as const, error: "Số điện thoại đã được sử dụng." };
    }
    return { success: false as const, error: "Không thể tạo người dùng. Vui lòng thử lại." };
  }
  revalidatePath("/users");
  return { success: true as const };
}
