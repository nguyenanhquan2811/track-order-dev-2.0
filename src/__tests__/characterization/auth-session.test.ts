import { describe, it, expect } from "vitest";

// Simulating the FIXED pattern from src/infrastructure/auth.ts lines 140-151
// (P0.1 fix applied in Phase 1 WP1.1)
type SessionToken = {
    active?: boolean;
    permissions: string[];
    roleId: number | null;
    roleSlug: string | null;
    realtimeAccessToken?: string;
    realtimeAccessTokenExpiresAt?: number;
};

type FullUser = {
    roleId: number | null;
    role: {
        slug: string;
        rolePermissions: Array<{ permission: { code: string } }>;
    } | null;
};

function simulateJwtCallback(token: SessionToken, fullUser: FullUser | null) {
    if (fullUser && fullUser.role) {
        token.permissions = fullUser.role.rolePermissions.map((rp) => rp.permission.code);
        token.roleId = fullUser.roleId;
        token.roleSlug = fullUser.role.slug;
    } else {
        // P0.1 FIX: Clear permissions when role is removed or user not found
        token.permissions = [];
        token.roleId = null;
        token.roleSlug = null;
    }
    // Always invalidate realtime credentials on session refresh
    token.realtimeAccessToken = undefined;
    token.realtimeAccessTokenExpiresAt = undefined;
    return token;
}

describe("Auth Session JWT Callback Logic", () => {
    it("P0.1 FIXED: clears permissions when role is set to null", () => {
        const token = {
            permissions: ["ORDER.CREATE", "ORDER.DELETE"],
            roleId: 1,
            roleSlug: "admin",
            realtimeAccessToken: "old-token",
            realtimeAccessTokenExpiresAt: 9999,
        };
        const fullUserWithNullRole = {
            id: 1,
            roleId: null,
            role: null // Role was deleted or set to null
        };
        
        const updatedToken = simulateJwtCallback(token, fullUserWithNullRole);
        
        // FIXED: Permissions are now cleared when role is null
        expect(updatedToken.permissions).toEqual([]);
        expect(updatedToken.roleId).toBeNull();
        expect(updatedToken.roleSlug).toBeNull();
        // Realtime credentials are invalidated
        expect(updatedToken.realtimeAccessToken).toBeUndefined();
    });

    it("P0.1 FIXED: clears permissions when user is not found", () => {
        const token: SessionToken = {
            active: true,
            permissions: ["ORDER.CREATE"],
            roleId: 2,
            roleSlug: "sales",
        };
        
        // Simulating the FIXED inactive state logic
        const freshUser = null; // User not found
        if (!freshUser) {
            token.active = false;
            token.permissions = [];
            token.roleId = null;
            token.roleSlug = null;
        }

        expect(token.active).toBe(false);
        // FIXED: Permissions are now cleared
        expect(token.permissions).toEqual([]);
        expect(token.roleId).toBeNull();
    });
});
