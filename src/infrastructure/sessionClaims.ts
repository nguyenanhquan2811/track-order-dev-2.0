import type { JWT } from "next-auth/jwt";
import type { RoleSlug } from "@/types/auth";

export interface CurrentSessionUser {
  name: string;
  phone_number: string;
  isActive: boolean;
  roleId: number | null;
  sessionVersion: number;
  authorizationVersion: number;
  role: {
    slug: string;
    rolePermissions: Array<{ permission: { code: string } }>;
  } | null;
}

/**
 * Đồng bộ claims RBAC vào JWT hiện tại mà không biến một lần đổi quyền thành
 * đăng xuất. sessionVersion vẫn là ranh giới thu hồi cứng cho mật khẩu, định
 * danh đăng nhập và trạng thái tài khoản.
 */
export function refreshSessionClaims(token: JWT, user: CurrentSessionUser | null): JWT | null {
  if (!user || !user.isActive || token.sessionVersion !== user.sessionVersion) {
    return null;
  }

  const permissions = user.role
    ? user.role.rolePermissions.map(({ permission }) => permission.code)
    : [];
  const roleId = user.role ? user.roleId : null;
  const roleSlug = user.role ? user.role.slug as RoleSlug : null;
  const authorizationChanged = token.authorizationVersion !== user.authorizationVersion
    || token.roleId !== roleId
    || token.roleSlug !== roleSlug
    || !samePermissions(token.permissions, permissions);

  token.name = user.name;
  token.phone = user.phone_number;
  token.active = true;
  token.roleId = roleId;
  token.roleSlug = roleSlug;
  token.permissions = permissions;
  token.authorizationVersion = user.authorizationVersion;

  if (authorizationChanged) {
    // Realtime credentials chứa permission claims, nên phải ký lại cùng JWT mới.
    token.channelToken = undefined;
    token.globalChannelToken = undefined;
    token.realtimeAccessToken = undefined;
    token.realtimeAccessTokenExpiresAt = undefined;
  }

  return token;
}

function samePermissions(current: unknown, fresh: string[]): boolean {
  if (!Array.isArray(current) || current.length !== fresh.length) return false;
  const currentCodes = current.filter((code): code is string => typeof code === "string");
  if (currentCodes.length !== fresh.length) return false;
  const freshCodes = new Set(fresh);
  return currentCodes.every((code) => freshCodes.has(code));
}
