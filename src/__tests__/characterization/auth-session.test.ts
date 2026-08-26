import { describe, expect, it } from "vitest";
import type { JWT } from "next-auth/jwt";
import {
  refreshSessionClaims,
  type CurrentSessionUser,
} from "@/infrastructure/sessionClaims";

function makeToken(overrides: Partial<JWT> = {}): JWT {
  return {
    id: 7,
    phone: "0900000001",
    roleId: 2,
    roleSlug: "sales",
    permissions: ["order:view"],
    active: true,
    sessionVersion: 3,
    authorizationVersion: 4,
    ...overrides,
  } as JWT;
}

function makeUser(overrides: Partial<CurrentSessionUser> = {}): CurrentSessionUser {
  return {
    name: "User",
    phone_number: "0900000001",
    isActive: true,
    roleId: 2,
    sessionVersion: 3,
    authorizationVersion: 4,
    role: {
      slug: "sales",
      rolePermissions: [{ permission: { code: "order:view" } }],
    },
    ...overrides,
  };
}

describe("Auth session claim refresh", () => {
  it("giữ session và rotate JWT/Realtime claims khi role hoặc permission đổi", () => {
    const token = makeToken({
      realtimeAccessToken: "old-realtime-token",
      realtimeAccessTokenExpiresAt: Date.now() + 60_000,
      globalChannelToken: "old-global-channel",
    });
    const user = makeUser({
      roleId: 3,
      authorizationVersion: 5,
      role: {
        slug: "delivery",
        rolePermissions: [{ permission: { code: "order:update:delivery" } }],
      },
    });

    const refreshed = refreshSessionClaims(token, user);

    expect(refreshed).not.toBeNull();
    expect(refreshed).toMatchObject({
      roleId: 3,
      roleSlug: "delivery",
      permissions: ["order:update:delivery"],
      sessionVersion: 3,
      authorizationVersion: 5,
    });
    expect(refreshed?.realtimeAccessToken).toBeUndefined();
    expect(refreshed?.realtimeAccessTokenExpiresAt).toBeUndefined();
    expect(refreshed?.globalChannelToken).toBeUndefined();
  });

  it("không rotate Realtime token khi authorization claims không đổi", () => {
    const token = makeToken({ realtimeAccessToken: "current-realtime-token" });

    const refreshed = refreshSessionClaims(token, makeUser());

    expect(refreshed?.realtimeAccessToken).toBe("current-realtime-token");
  });

  it("vẫn thu hồi cứng khi sessionVersion đổi", () => {
    const refreshed = refreshSessionClaims(
      makeToken({ sessionVersion: 3 }),
      makeUser({ sessionVersion: 4 }),
    );

    expect(refreshed).toBeNull();
  });

  it("giữ phiên nhưng xóa toàn bộ quyền khi role bị gỡ", () => {
    const refreshed = refreshSessionClaims(
      makeToken(),
      makeUser({ roleId: null, role: null, authorizationVersion: 5 }),
    );

    expect(refreshed).toMatchObject({
      roleId: null,
      roleSlug: null,
      permissions: [],
      authorizationVersion: 5,
    });
  });
});
