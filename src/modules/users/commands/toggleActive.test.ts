import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  revalidatePath: vi.fn(),
  userFindUnique: vi.fn(),
  userCount: vi.fn(),
  userUpdate: vi.fn(),
  subscriptionUpdateMany: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({
      user: {
        findUnique: mocks.userFindUnique,
        count: mocks.userCount,
        update: mocks.userUpdate,
      },
      pushSubscription: { updateMany: mocks.subscriptionUpdateMany },
    })),
  },
}));

import { toggleActiveAction } from "./toggleActive";

describe("user deactivation push lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 1, isActive: true, roleSlug: "admin", permissions: ["user:update:infor"] });
    mocks.userFindUnique.mockResolvedValue({ id: 2, isActive: true, role: { slug: "sales" } });
    mocks.userUpdate.mockResolvedValue({});
    mocks.subscriptionUpdateMany.mockResolvedValue({ count: 2 });
  });

  it("deactivate toàn bộ active push subscriptions trong cùng transaction", async () => {
    await expect(toggleActiveAction({ userId: 2, isActive: false }))
      .resolves.toEqual({ success: true });

    expect(mocks.userUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 2 },
      data: expect.objectContaining({
        isActive: false,
        sessionVersion: { increment: 1 },
      }),
    }));
    expect(mocks.subscriptionUpdateMany).toHaveBeenCalledWith({
      where: { userId: 2, active: true },
      data: { active: false },
    });
  });

  it("không deactivate subscription khi kích hoạt lại user", async () => {
    mocks.userFindUnique.mockResolvedValue({ id: 2, isActive: false, role: { slug: "sales" } });
    await toggleActiveAction({ userId: 2, isActive: true });
    expect(mocks.userUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sessionVersion: { increment: 1 } }),
    }));
    expect(mocks.subscriptionUpdateMany).not.toHaveBeenCalled();
  });
});
