import "server-only";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { Prisma } from "@prisma/client";

const AssignRoleSchema = z.object({
  userId: z.number().int().positive(),
  roleId: z.number().int().positive().nullable(),
});

export async function assignRoleAction(input: unknown) {
  const actor = await requireActor();
  const data = AssignRoleSchema.parse(input);

  // Cannot change own role
  if (data.userId === actor.id) {
    return { success: false, error: 'Không thể thay đổi vai trò của chính mình.' };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      let nextRoleSlug: string | null = null;
      if (data.roleId !== null) {
        const role = await tx.role.findUnique({ where: { id: data.roleId } });
        if (!role) return { success: false as const, error: "Vai trò không tồn tại." };
        nextRoleSlug = role.slug;
        if (role.slug === "admin" && actor.roleSlug !== "admin") {
          return { success: false as const, error: "Chỉ quản trị viên được gán vai trò quản trị." };
        }
      }

      const targetUser = await tx.user.findUnique({
        where: { id: data.userId },
        include: { role: true },
      });
      if (!targetUser) return { success: false as const, error: "Không tìm thấy người dùng" };
      const activeAdminCount = targetUser.role?.slug === "admin"
        ? await tx.user.count({ where: { isActive: true, role: { slug: "admin" } } })
        : 0;
      if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.USER.ROLE_ASSIGN, {
        targetUserId: targetUser.id,
        targetRoleSlug: targetUser.role?.slug ?? null,
        targetIsActive: targetUser.isActive,
        nextRoleSlug,
        activeAdminCount,
      }).allowed) return { success: false as const, error: "Bạn không có quyền gán vai trò này." };
      if (
        targetUser.role?.slug === "admin" &&
        targetUser.isActive &&
        data.roleId !== targetUser.roleId
      ) {
        if ((activeAdminCount ?? 0) <= 1) {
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
