import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  revalidatePath: vi.fn(),
  loggerError: vi.fn(),
  permissionFindFirst: vi.fn(),
  roleFindUnique: vi.fn(),
  roleUpdate: vi.fn(),
  rolePermissionDeleteMany: vi.fn(),
  rolePermissionCreateMany: vi.fn(),
  userUpdateMany: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requirePermissionV2: mocks.requirePermission }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: mocks.loggerError } }));
vi.mock("@/infrastructure/db", () => ({
  prisma: {
    permission: { findFirst: mocks.permissionFindFirst },
    role: { findUnique: mocks.roleFindUnique },
    user: { updateMany: mocks.userUpdateMany },
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({
      role: { update: mocks.roleUpdate },
      rolePermission: {
        deleteMany: mocks.rolePermissionDeleteMany,
        createMany: mocks.rolePermissionCreateMany,
      },
      user: { updateMany: mocks.userUpdateMany },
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
    mocks.requirePermission.mockResolvedValue({ id: 1, roleId: 99 });
    mocks.roleFindUnique.mockResolvedValue({ slug: "sales" });
    mocks.rolePermissionDeleteMany.mockResolvedValue({ count: 1 });
    mocks.rolePermissionCreateMany.mockResolvedValue({ count: 1 });
    mocks.userUpdateMany.mockResolvedValue({ count: 2 });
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
      where: { roleId: 2 },
      data: {
        roleId: null,
        authorizationVersion: { increment: 1 },
      },
    });
  });
});
