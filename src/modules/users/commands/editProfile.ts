import "server-only";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { PERMISSIONS } from "@/permissions/registry";
import { Prisma } from "@prisma/client";

const EditProfileSchema = z.object({
  userId: z.number().int().positive(),
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().regex(/^0[35789][0-9]{8}$/, "Số điện thoại không đúng định dạng."),
});

export async function editProfileAction(input: unknown) {
  const actor = await requireActor();
  const data = EditProfileSchema.parse(input);
  
  // Only self-edit or admin with user:update:infor
  if (data.userId !== actor.id && !actor.permissions.includes(PERMISSIONS.USER.UPDATE)) {
    return { success: false, error: 'Cannot edit other users profile' };
  }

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
      data: { name: data.name, phone_number: data.phone },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false as const, error: "Số điện thoại đã tồn tại" };
    }
    throw error;
  }

  revalidatePath("/users");
  return { success: true };
}
