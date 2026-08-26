import "server-only";
import { prisma } from "@/infrastructure/db";
import { requirePermissionV2 } from "@/modules/authz";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { PERMISSIONS } from "@/permissions/registry";
import { passwordSchema } from "../passwordSchema";

const ResetPasswordSchema = z.object({
  userId: z.number().int().positive(),
  newPassword: passwordSchema,
});

export async function resetPasswordAction(input: unknown) {
  // Use the specific reset password permission
  await requirePermissionV2(PERMISSIONS.USER.RESET_PASSWORD);
  const data = ResetPasswordSchema.parse(input);

  const hashedPassword = await bcrypt.hash(data.newPassword, 12);

  await prisma.user.update({
    where: { id: data.userId },
    data: {
      password: hashedPassword,
      sessionVersion: { increment: 1 },
    },
  });

  revalidatePath("/users");
  return { success: true };
}
