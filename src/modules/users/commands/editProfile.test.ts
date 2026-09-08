import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  revalidatePath: vi.fn(),
  userFindUnique: vi.fn(),
  userFindFirst: vi.fn(),
  userUpdate: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
      findFirst: mocks.userFindFirst,
      update: mocks.userUpdate,
    },
  },
}));

import { editProfileAction } from "./editProfile";
import { PERMISSIONS } from "@/permissions/registry";

describe("editProfileAction session revocation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 2, isActive: true, roleSlug: "user", permissions: [PERMISSIONS.USER.UPDATE] });
    mocks.userFindFirst.mockResolvedValue(null);
    mocks.userUpdate.mockResolvedValue({});
  });

  it("thu hồi session khi đổi số điện thoại đăng nhập", async () => {
    mocks.userFindUnique.mockResolvedValue({ phone_number: "0900000001" });

    await editProfileAction({ userId: 2, name: "User", phone: "0900000002" });

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 2 },
      data: {
        name: "User",
        phone_number: "0900000002",
        sessionVersion: { increment: 1 },
      },
    });
  });

  it("không đăng xuất user khi chỉ đổi tên", async () => {
    mocks.userFindUnique.mockResolvedValue({ phone_number: "0900000001" });

    await editProfileAction({ userId: 2, name: "Tên mới", phone: "0900000001" });

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { name: "Tên mới", phone_number: "0900000001" },
    });
  });
});
