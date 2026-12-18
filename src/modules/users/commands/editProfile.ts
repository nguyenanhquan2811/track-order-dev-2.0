import "server-only";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

const EditProfileSchema = z.object({
  userId: z.number().int().positive(),
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().regex(/^0[35789][0-9]{8}$/, "Số điện thoại không đúng định dạng."),
});

export async function editProfileAction(input: unknown) {
  const actor = await requireActor();
  const data = EditProfileSchema.parse(input);

  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.USER.PROFILE_EDIT, { targetUserId: data.userId }).allowed) {
    return { success: false, error: 'Bạn không có quyền chỉnh sửa thông tin người dùng này.' };
  }

  const currentUser = await prisma.user.findUnique({
    where: { id: data.userId },
    select: { phone_number: true },
  });
  if (!currentUser) return { success: false, error: "Không tìm thấy người dùng" };

  // Check phone uniqueness
  const existing = await prisma.user.findFirst({
    where: { phone_number: data.phone, id: { not: data.userId } },
  });
  if (existing) {
    return { success: false, error: 'Số điện thoại đã tồn tại' };
  }

  try {
    await prisma.user.update({
      where: { id: data.userId },
      data: {
        name: data.name,
        phone_number: data.phone,
        // Số điện thoại là định danh đăng nhập. Thu hồi session để token cũ
        // không tiếp tục mang định danh trước khi thay đổi.
        ...(currentUser.phone_number !== data.phone ? {
          sessionVersion: { increment: 1 },
        } : {}),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false as const, error: "Số điện thoại đã tồn tại" };
    }
    return { success: false as const, error: "Không thể cập nhật thông tin người dùng. Vui lòng thử lại." };
  }

  revalidatePath("/users");
  return { success: true };
}
