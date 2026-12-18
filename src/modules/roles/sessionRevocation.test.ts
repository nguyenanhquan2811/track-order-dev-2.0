import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  revalidatePath: vi.fn(),
  loggerError: vi.fn(),
  permissionFindFirst: vi.fn(),
  roleFindUnique: vi.fn(),
  roleUpdate: vi.fn(),
  rolePermissionDeleteMany: vi.fn(),
  rolePermissionCreateMany: vi.fn(),
  userUpdateMany: vi.fn(),
  userCount: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor, requireBusinessActionV1: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: mocks.loggerError } }));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    permission: { findFirst: mocks.permissionFindFirst },
    role: { findUnique: mocks.roleFindUnique },
    user: { updateMany: mocks.userUpdateMany },
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({
      role: { update: mocks.roleUpdate, findUnique: mocks.roleFindUnique },
      rolePermission: {
        deleteMany: mocks.rolePermissionDeleteMany,
        createMany: mocks.rolePermissionCreateMany,
      },
      user: { updateMany: mocks.userUpdateMany, count: mocks.userCount },
    })),
  },
}));

import {
  unassignAllUsersFromRoleAction,
  updateRolePermissionsAction,
} from "./actions";

describe("role authorization claim rotation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireActor.mockResolvedValue({ id: 1, roleId: 99, isActive: true, roleSlug: "admin", permissions: ["role:update", "role:delete"] });
    mocks.roleFindUnique.mockResolvedValue({ slug: "sales" });
    mocks.rolePermissionDeleteMany.mockResolvedValue({ count: 1 });
    mocks.rolePermissionCreateMany.mockResolvedValue({ count: 1 });
    mocks.userUpdateMany.mockResolvedValue({ count: 2 });
    mocks.userCount.mockResolvedValue(0);
  });

  it("rotate authorization claims của mọi user khi bộ quyền của role thay đổi", async () => {
    await expect(updateRolePermissionsAction({ roleId: 2, permissionIds: [5] }))
      .resolves.toEqual({ success: true, message: "Cập nhật vai trò thành công." });

    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: { roleId: 2 },
      data: {
        authorizationVersion: { increment: 1 },
      },
    });
  });

  it("rotate authorization claims khi gỡ role hàng loạt", async () => {
    await expect(unassignAllUsersFromRoleAction({ roleId: 2 }))
      .resolves.toEqual({
        success: true,
        message: "Gỡ vai trò khỏi người dùng thành công.",
        unassignedCount: 2,
      });

    expect(mocks.userUpdateMany).toHaveBeenCalledWith({
      where: { roleId: 2, isActive: false },
      data: {
        roleId: null,
        authorizationVersion: { increment: 1 },
      },
    });
  });

  it("không gỡ role hàng loạt khi còn user đang hoạt động", async () => {
    mocks.userCount.mockResolvedValue(1);

    await expect(unassignAllUsersFromRoleAction({ roleId: 2 })).resolves.toEqual({
      success: false,
      error: "Không thể gỡ vai trò: còn 1 người dùng đang hoạt động.",
    });
    expect(mocks.userUpdateMany).not.toHaveBeenCalled();
  });
});
