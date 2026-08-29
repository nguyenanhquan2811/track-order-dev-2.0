import "server-only";
import { prisma } from "@/infrastructure/db";
import { requirePermissionV2 } from "@/modules/authz";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { PERMISSIONS } from "@/permissions/registry";
import { Prisma } from "@prisma/client";

const AssignRoleSchema = z.object({
  userId: z.number().int().positive(),
  roleId: z.number().int().positive().nullable(),
});

export async function assignRoleAction(input: unknown) {
  const actor = await requirePermissionV2(PERMISSIONS.USER.UPDATE);
  const data = AssignRoleSchema.parse(input);

  // Cannot change own role
  if (data.userId === actor.id) {
    return { success: false, error: 'Không thể thay đổi vai trò của chính mình.' };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      if (data.roleId !== null) {
        const role = await tx.role.findUnique({ where: { id: data.roleId } });
        if (!role) return { success: false as const, error: "Vai trò không tồn tại." };
        if (role.slug === "admin" && actor.roleSlug !== "admin") {
          return { success: false as const, error: "Chỉ quản trị viên được gán vai trò quản trị." };
        }
      }

      const targetUser = await tx.user.findUnique({
        where: { id: data.userId },
        include: { role: true },
      });
      if (!targetUser) return { success: false as const, error: "Không tìm thấy người dùng" };
      if (
        targetUser.role?.slug === "admin" &&
        targetUser.isActive &&
        data.roleId !== targetUser.roleId
      ) {
        const otherActiveAdmins = await tx.user.count({
          where: { isActive: true, role: { slug: "admin" }, id: { not: data.userId } },
        });
        if (otherActiveAdmins === 0) {
          return { success: false as const, error: "Không thể gỡ vai trò của quản trị viên cuối cùng." };
        }
      }

      await tx.user.update({
        where: { id: data.userId },
        data: {
          roleId: data.roleId,
          authorizationVersion: { increment: 1 },
        },
      });
      return { success: true as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result.success) return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { success: false as const, error: "Dữ liệu quản trị vừa thay đổi. Vui lòng thử lại." };
    }
    return { success: false as const, error: "Không thể cập nhật vai trò. Vui lòng thử lại." };
  }

  revalidatePath("/users");
  return { success: true as const };
}
