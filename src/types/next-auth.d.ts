import type { RoleSlug } from "@/types/auth";


declare module "next-auth" {
  interface User {
    phone: string;
    roleId: number;
    roleSlug: RoleSlug;
    permissions: string[];
    active: boolean;
  }

  interface Session {
    user: {
      id: number;
      name: string;
      phone: string;
      roleId: number;
      roleSlug: RoleSlug;
      permissions: string[];
      active: boolean;
      channelToken?: string;
      globalChannelToken?: string;
      realtimeAccessToken?: string;
      realtimeAccessTokenExpiresAt?: number;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: number;
    phone: string;
    roleId: number;
    roleSlug: RoleSlug;
    permissions: string[];
    active: boolean;
    lastActiveCheck: number;
    channelToken?: string;
    globalChannelToken?: string;
    realtimeAccessToken?: string;
    realtimeAccessTokenExpiresAt?: number;
    lastSessionRefresh: number;   // Timestamp lần cuối refresh session (so sánh với DB)
  }
}

export { };
