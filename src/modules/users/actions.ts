"use server";

import { assignRoleAction as assignRole } from "./commands/assignRole";
import { createUserCommand as createUser } from "./commands/createUser";
import { deleteUserCommand as deleteUser } from "./commands/deleteUser";
import { editProfileAction as editProfile } from "./commands/editProfile";
import { resetPasswordAction as resetPassword } from "./commands/resetPassword";
import { toggleActiveAction as toggleActive } from "./commands/toggleActive";
import { AuthorizationError } from "@/modules/authz";
import { z, ZodError } from "zod";

const UpdateUserFromEditorSchema = z.object({
  userId: z.number().int().positive(),
  name: z.string(),
  phone: z.string(),
  roleId: z.number().int().positive().nullable().optional(),
  newPassword: z.string().optional(),
});

async function runUserAction<T>(action: () => Promise<T>): Promise<T | { success: false; error: string }> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: "Bạn không có quyền thực hiện thao tác này." };
    }
    if (error instanceof ZodError) {
      return { success: false, error: "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại." };
    }
    return { success: false, error: "Không thể hoàn tất thao tác. Vui lòng thử lại." };
  }
}

export async function assignRoleAction(input: unknown) {
  return runUserAction(() => assignRole(input));
}

export async function createUserCommand(input: unknown) {
  return runUserAction(() => createUser(input));
}

export async function deleteUserCommand(input: unknown) {
  return runUserAction(() => deleteUser(input));
}

export async function editProfileAction(input: unknown) {
  return runUserAction(() => editProfile(input));
}

export async function resetPasswordAction(input: unknown) {
  return runUserAction(() => resetPassword(input));
}

export async function toggleActiveAction(input: unknown) {
  return runUserAction(() => toggleActive(input));
}

/** Gom toàn bộ thao tác của form chỉnh sửa user vào một incoming request. */
export async function updateUserFromEditorAction(input: unknown) {
  return runUserAction(async () => {
    const data = UpdateUserFromEditorSchema.parse(input);

    const profileResult = await editProfile({
      userId: data.userId,
      name: data.name,
      phone: data.phone,
    });
    if (!profileResult.success) return profileResult;

    if (data.roleId !== undefined) {
      const roleResult = await assignRole({ userId: data.userId, roleId: data.roleId });
      if (!roleResult.success) return roleResult;
    }

    if (data.newPassword) {
      const passwordResult = await resetPassword({
        userId: data.userId,
        newPassword: data.newPassword,
      });
      if (!passwordResult.success) return passwordResult;
    }

    return { success: true as const };
  });
}
