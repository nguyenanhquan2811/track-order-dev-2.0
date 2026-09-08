import "server-only";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { Prisma } from "@prisma/client";

const ToggleActiveSchema = z.object({
  userId: z.number().int().positive(),
  isActive: z.boolean(),
});

export async function toggleActiveAction(input: unknown) {
  const actor = await requireActor();
  const data = ToggleActiveSchema.parse(input);

  // Cannot deactivate self
  if (data.userId === actor.id) {
    return { success: false, error: 'Không thể vô hiệu hóa chính mình' };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const targetUser = await tx.user.findUnique({
        where: { id: data.userId },
        include: { role: true },
      });
      if (!targetUser) return { success: false as const, error: "Không tìm thấy người dùng" };

      const activeAdminCount = targetUser.role?.slug === "admin"
        ? await tx.user.count({ where: { isActive: true, role: { slug: "admin" } } })
        : 0;
      if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.USER.ACTIVE_STATUS_UPDATE, {
        targetUserId: targetUser.id,
        targetRoleSlug: targetUser.role?.slug ?? null,
        targetIsActive: targetUser.isActive,
        nextIsActive: data.isActive,
        activeAdminCount,
      }).allowed) return { success: false as const, error: "Bạn không có quyền cập nhật trạng thái người dùng này." };

      if (!data.isActive && targetUser.isActive && targetUser.role?.slug === "admin") {
        if ((activeAdminCount ?? 0) <= 1) {
          return { success: false as const, error: "Không thể vô hiệu hóa admin cuối cùng" };
        }
      }

      await tx.user.update({
        where: { id: data.userId },
        data: {
          isActive: data.isActive,
          sessionVersion: { increment: 1 },
        },
      });
      if (!data.isActive) {
        await tx.pushSubscription.updateMany({
          where: { userId: data.userId, active: true },
          data: { active: false },
        });
      }
      return { success: true as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result.success) return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { success: false as const, error: "Dữ liệu admin vừa thay đổi. Vui lòng thử lại." };
    }
    return { success: false as const, error: "Không thể cập nhật trạng thái người dùng. Vui lòng thử lại." };
  }

  revalidatePath("/users");
  return { success: true as const };
}
