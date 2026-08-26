import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { prisma } from "@/infrastructure/db";
import type { RoleSlug } from "@/types/auth";
import { createRealtimeCredentials } from "@/lib/crypto";
import { logger } from "@/infrastructure/logger";
import { authorizeCredentials } from "@/infrastructure/credentialsAuth";
import { REALTIME_TOKEN_REFRESH_MARGIN_MS } from "@/lib/realtimeTokenPolicy";

export const { handlers, auth, signIn, signOut } = NextAuth({
  // trustHost: true = cho phép dùng host domain tự config
  trustHost: true,

  // providers: danh sách các phương thức đăng nhập
  providers: [
    // credentials: đăng nhập bằng username/password
    Credentials({
      name: "Credentials",
      credentials: {
        phone: { label: "Số điện thoại", type: "text" },
        password: { label: "Mật khẩu", type: "password" },
        turnstileResponse: { label: "Turnstile", type: "hidden" },
      },

      authorize: authorizeCredentials,
    }),
  ],

  // jwt = json web token (lưu trong cookie)
  session: {
    strategy: "jwt",
  },

  // pages: custom page login
  pages: {
    signIn: "/login",
  },

  // callbacks: xử lý logic jwt và session
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = Number(user.id);
        token.phone = user.phone;
        token.roleId = user.roleId;
        token.roleSlug = user.roleSlug;
        token.permissions = user.permissions;
        token.active = user.active;
        token.sessionVersion = user.sessionVersion;
      }

      if (!user) try {
        // Mọi thay đổi nhạy cảm tăng sessionVersion; mismatch thu hồi JWT cũ.
        const freshUser = await prisma.user.findUnique({
          where: { id: Number(token.id) },
          select: { isActive: true, sessionVersion: true },
        });

        if (!freshUser) return null;

        if (token.sessionVersion !== freshUser.sessionVersion) return null;

        // Cập nhật trạng thái active ngay lập tức nếu có thay đổi
        token.active = freshUser.isActive;
      } catch (err) {
        logger.error("Không thể refresh session", {
          errorType: err instanceof Error ? err.name : "UnknownError",
        });
        // Không dùng claims cũ khi không thể xác minh trạng thái session trong DB.
        return null;
      }

      const realtimeTokenExpiresAt = typeof token.realtimeAccessTokenExpiresAt === 'number'
        ? token.realtimeAccessTokenExpiresAt
        : 0;
      if (
        !token.realtimeAccessToken ||
        realtimeTokenExpiresAt < Date.now() + REALTIME_TOKEN_REFRESH_MARGIN_MS
      ) {
        const credentials = createRealtimeCredentials(
          Number(token.id),
          Array.isArray(token.permissions) ? token.permissions : [],
          Number(token.sessionVersion),
        );
        token.realtimeAccessToken = credentials?.accessToken;
        token.realtimeAccessTokenExpiresAt = credentials?.accessTokenExpiresAt;
        token.channelToken = credentials?.channelToken;
        token.globalChannelToken = credentials?.globalChannelToken;
      }

      return token;
    },

    // Session
    async session({ session, token }) {
      return {
        ...session,
        user: {
          id: token.id as number,
          name: session.user?.name ?? "",
          phone: token.phone as string,
          roleId: token.roleId as number,
          roleSlug: token.roleSlug as RoleSlug,
          permissions: token.permissions as string[],
          active: token.active as boolean,
          channelToken: token.channelToken as string | undefined,
          globalChannelToken: token.globalChannelToken as string | undefined,
          realtimeAccessToken: token.realtimeAccessToken as string | undefined,
          realtimeAccessTokenExpiresAt: token.realtimeAccessTokenExpiresAt as number | undefined,
        },
      };
    },
  },
});
