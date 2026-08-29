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

import { updateUserFromEditorAction } from "./actions";

describe("updateUserFromEditorAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.editProfile.mockResolvedValue({ success: true });
    mocks.assignRole.mockResolvedValue({ success: true });
    mocks.resetPassword.mockResolvedValue({ success: true });
  });

  it("runs profile, role and password changes inside one composite action", async () => {
    const result = await updateUserFromEditorAction({
      userId: 7,
      name: "Nguyen Van A",
      phone: "0901234567",
      roleId: 2,
      newPassword: "a-secure-passphrase",
    });

    expect(result).toEqual({ success: true, message: "Cập nhật người dùng thành công." });
    expect(mocks.editProfile).toHaveBeenCalledOnce();
    expect(mocks.assignRole).toHaveBeenCalledOnce();
    expect(mocks.resetPassword).toHaveBeenCalledOnce();
  });

  it("skips unchanged optional operations", async () => {
    await updateUserFromEditorAction({
      userId: 7,
      name: "Nguyen Van A",
      phone: "0901234567",
    });

    expect(mocks.editProfile).toHaveBeenCalledOnce();
    expect(mocks.assignRole).not.toHaveBeenCalled();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });
});
