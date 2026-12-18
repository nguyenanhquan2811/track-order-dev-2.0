import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  revalidatePath: vi.fn(),
  roleFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  userCount: vi.fn(),
  userUpdate: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({
      role: { findUnique: mocks.roleFindUnique },
      user: {
        findUnique: mocks.userFindUnique,
        count: mocks.userCount,
        update: mocks.userUpdate,
      },
    })),
  },
}));

import { assignRoleAction } from "./assignRole";

describe("assignRoleAction authorization claim rotation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 1, isActive: true, roleSlug: "admin", permissions: ["user:update:infor"] });
    mocks.roleFindUnique.mockResolvedValue({ id: 3, slug: "sales" });
    mocks.userFindUnique.mockResolvedValue({
      id: 2,
      isActive: true,
      roleId: 2,
      role: { slug: "delivery" },
    });
    mocks.userUpdate.mockResolvedValue({});
  });

  it("rotate authorization claims mà không thu hồi session khi đổi role", async () => {
    await expect(assignRoleAction({ userId: 2, roleId: 3 }))
      .resolves.toEqual({ success: true });

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 2 },
      data: {
        roleId: 3,
        authorizationVersion: { increment: 1 },
      },
    });
  });
});
