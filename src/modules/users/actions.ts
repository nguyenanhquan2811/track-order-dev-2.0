"use server";

import { assignRoleAction as assignRole } from "./commands/assignRole";
import { createUserCommand as createUser } from "./commands/createUser";
import { deleteUserCommand as deleteUser } from "./commands/deleteUser";
import { editProfileAction as editProfile } from "./commands/editProfile";
import { resetPasswordAction as resetPassword } from "./commands/resetPassword";
import { toggleActiveAction as toggleActive } from "./commands/toggleActive";

export async function assignRoleAction(input: unknown) {
  return assignRole(input);
}

export async function createUserCommand(input: unknown) {
  return createUser(input);
}

export async function deleteUserCommand(input: unknown) {
  return deleteUser(input);
}

export async function editProfileAction(input: unknown) {
  return editProfile(input);
}

export async function resetPasswordAction(input: unknown) {
  return resetPassword(input);
}

export async function toggleActiveAction(input: unknown) {
  return toggleActive(input);
}
