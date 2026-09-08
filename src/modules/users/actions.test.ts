import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  editProfile: vi.fn(),
  assignRole: vi.fn(),
  resetPassword: vi.fn(),
}));

vi.mock("./commands/editProfile", () => ({ editProfileAction: mocks.editProfile }));
vi.mock("./commands/assignRole", () => ({ assignRoleAction: mocks.assignRole }));
vi.mock("./commands/resetPassword", () => ({ resetPasswordAction: mocks.resetPassword }));
vi.mock("./commands/createUser", () => ({ createUserCommand: vi.fn() }));
vi.mock("./commands/deleteUser", () => ({ deleteUserCommand: vi.fn() }));
vi.mock("./commands/toggleActive", () => ({ toggleActiveAction: vi.fn() }));
vi.mock("@/modules/authz", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
}));

import { assignRoleAction, editProfileAction, resetPasswordAction } from "./actions";

describe("independent user editor actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.editProfile.mockResolvedValue({ success: true });
    mocks.assignRole.mockResolvedValue({ success: true });
    mocks.resetPassword.mockResolvedValue({ success: true });
  });

  it("runs each sub-action through an independent request", async () => {
    await editProfileAction({ userId: 7, name: "Nguyen Van A", phone: "0901234567" });
    await assignRoleAction({ userId: 7, roleId: 2 });
    await resetPasswordAction({ userId: 7, newPassword: "a-secure-passphrase" });
    expect(mocks.editProfile).toHaveBeenCalledOnce();
    expect(mocks.assignRole).toHaveBeenCalledOnce();
    expect(mocks.resetPassword).toHaveBeenCalledOnce();
  });

  it("does not couple a profile edit to role or password writes", async () => {
    await editProfileAction({ userId: 7, name: "Nguyen Van A", phone: "0901234567" });
    expect(mocks.editProfile).toHaveBeenCalledOnce();
    expect(mocks.assignRole).not.toHaveBeenCalled();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });
});
