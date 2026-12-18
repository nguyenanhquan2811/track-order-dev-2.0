import "server-only";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { Prisma } from "@prisma/client";

const DeleteUserSchema = z.object({ userId: z.number().int().positive() });

export async function deleteUserCommand(input: unknown) {
  const actor = await requireActor();
  const { userId } = DeleteUserSchema.parse(input);
  if (actor.id === userId) return { success: false as const, error: "Không thể tự xóa tài khoản đang đăng nhập." };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: userId }, include: { role: true } });
      if (!target) return { success: false as const, error: "Không tìm thấy người dùng." };
      const activeAdminCount = target.role?.slug === "admin"
        ? await tx.user.count({ where: { isActive: true, role: { slug: "admin" } } })
        : 0;
      if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.USER.DELETE, { targetUserId: target.id, targetRoleSlug: target.role?.slug ?? null, targetIsActive: target.isActive, activeAdminCount }).allowed) {
        return { success: false as const, error: "Bạn không có quyền xóa người dùng này." };
      }
      if (target.isActive && target.role?.slug === "admin") {
        if ((activeAdminCount ?? 0) <= 1) {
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
