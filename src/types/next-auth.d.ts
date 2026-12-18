import type { RoleSlug } from "@/types/auth";


declare module "next-auth" {
  interface User {
    phone: string;
    roleId: number;
    roleSlug: RoleSlug;
    permissions: string[];
    active: boolean;
    sessionVersion: number;
    authorizationVersion: number;
  }

  interface Session {
    user: {
      id: number;
      name: string;
      phone: string;
      roleId: number | null;
      roleSlug: RoleSlug | null;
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
    roleId: number | null;
    roleSlug: RoleSlug | null;
    permissions: string[];
    active: boolean;
    channelToken?: string;
    globalChannelToken?: string;
    realtimeAccessToken?: string;
    realtimeAccessTokenExpiresAt?: number;
    sessionVersion: number;
    authorizationVersion: number;
  }
}

export { };
