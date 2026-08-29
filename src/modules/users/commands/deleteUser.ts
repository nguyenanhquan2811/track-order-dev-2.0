import "server-only";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { Prisma } from "@prisma/client";

const DeleteUserSchema = z.object({ userId: z.number().int().positive() });

export async function deleteUserCommand(input: unknown) {
  const actor = await requirePermissionV2(PERMISSIONS.USER.DELETE);
  const { userId } = DeleteUserSchema.parse(input);
  if (actor.id === userId) return { success: false as const, error: "Không thể tự xóa tài khoản đang đăng nhập." };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: userId }, include: { role: true } });
      if (!target) return { success: false as const, error: "Không tìm thấy người dùng." };
      if (target.isActive && target.role?.slug === "admin") {
        const otherActiveAdmins = await tx.user.count({
          where: { id: { not: userId }, isActive: true, role: { slug: "admin" } },
        });
        if (otherActiveAdmins === 0) {
          return { success: false as const, error: "Không thể xóa quản trị viên cuối cùng." };
        }
      }
      await tx.user.delete({ where: { id: userId } });
      return { success: true as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result.success) return result;
    revalidatePath("/users");
    return { success: true as const };
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return { success: false as const, error: "Người dùng đang liên kết với dữ liệu khác nên chưa thể xóa." };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { success: false as const, error: "Dữ liệu quản trị vừa thay đổi. Vui lòng thử lại." };
    }
    return { success: false as const, error: "Không thể xóa người dùng. Vui lòng thử lại." };
  }
}
