import "server-only";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { passwordSchema } from "../passwordSchema";

const ResetPasswordSchema = z.object({
  userId: z.number().int().positive(),
  newPassword: passwordSchema,
});

export async function resetPasswordAction(input: unknown) {
  // Use the specific reset password permission
  const data = ResetPasswordSchema.parse(input);
  const actor = await requireActor();
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.USER.PASSWORD_RESET, { targetUserId: data.userId }).allowed) {
    return { success: false as const, error: "Bạn không có quyền đặt lại mật khẩu." };
  }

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
