import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  hash: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("@/infrastructure/db", () => ({ prisma: { user: { update: mocks.update } } }));
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { resetPasswordAction } from "./resetPassword";
import { PERMISSIONS } from "@/permissions/registry";

describe("resetPasswordAction session revocation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 2, isActive: true, roleSlug: "user", permissions: [PERMISSIONS.USER.RESET_PASSWORD] });
    mocks.hash.mockResolvedValue("new-password-hash");
    mocks.update.mockResolvedValue({ id: 7 });
  });

  it("tăng sessionVersion cùng transaction cập nhật password", async () => {
    await resetPasswordAction({ userId: 7, newPassword: "a-secure-passphrase" });
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: {
        password: "new-password-hash",
        sessionVersion: { increment: 1 },
      },
    });
  });
});
