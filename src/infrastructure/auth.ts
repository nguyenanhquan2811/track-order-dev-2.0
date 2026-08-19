import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/infrastructure/db";
import type { RoleSlug } from "@/types/auth";
import { createRealtimeCredentials } from "@/lib/crypto";

// Định nghĩa Custom Error Class
class InactiveAccountError extends CredentialsSignin {
  code = "INACTIVE_ACCOUNT";
}

class IncorrectPasswordError extends CredentialsSignin {
  code = "INCORRECT_PASSWORD";
}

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
      },

      // authorize: xử lý logic đăng nhập
      async authorize(credentials) {
        const phone = credentials?.phone;
        const password = credentials?.password;

        // kiểm tra thông tin đăng nhập
        if (!phone || !password || typeof phone !== "string" || typeof password !== "string") {
          return null;
        }

        // query database
        const user = await prisma.user.findUnique({
          where: { phone_number: phone },
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        });

        // kiểm tra user có tồn tại, đang hoạt động và có vai trò không
        if (!user) {
          return null;
        }

        // so sánh mật khẩu
        const isValidPassword = await bcrypt.compare(password, user.password);
        if (!isValidPassword) {
          throw new IncorrectPasswordError();
        }

        // check trạng thái hoạt động
        if (user.isActive === false || !user.roleId || !user.role) {
          throw new InactiveAccountError();
        }

        // trả về thông tin user
        return {
          id: String(user.id),
          name: user.name,
          phone: user.phone_number,
          roleId: user.roleId,
          roleSlug: user.role.slug as RoleSlug,
          permissions: user.role.rolePermissions.map((item) => item.permission.code),
          active: user.isActive,
        };
      },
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
        token.lastActiveCheck = Date.now();
        token.lastSessionRefresh = Date.now();
      }

      if (!user) try {
        // Query database để kiểm tra flag cập nhật session và trạng thái hoạt động (nhẹ)
        const freshUser = await prisma.user.findUnique({
          where: { id: Number(token.id) },
          select: { isActive: true, sessionRefreshRequestedAt: true },
        });

        if (!freshUser) {
          token.active = false;
          token.permissions = [];
          token.roleId = null;
          token.roleSlug = null;
          return token;
        }

        // Cập nhật trạng thái active ngay lập tức nếu có thay đổi
        token.active = freshUser.isActive;

        const lastSync = (token.lastSessionRefresh as number) ?? 0;
        const requestedAt = freshUser.sessionRefreshRequestedAt?.getTime() ?? 0;

        // Nếu admin yêu cầu refresh session (sau khi đổi quyền/role)
        if (requestedAt > lastSync) {
          const fullUser = await prisma.user.findUnique({
            where: { id: Number(token.id) },
            include: {
              role: {
                include: {
                  rolePermissions: { include: { permission: true } },
                },
              },
            },
          });

          if (fullUser && fullUser.role) {
            token.permissions = fullUser.role.rolePermissions.map(rp => rp.permission.code);
            token.roleId = fullUser.roleId;
            token.roleSlug = fullUser.role.slug as RoleSlug;
          } else {
            // P0.1 FIX: Clear permissions when role is removed or user not found
            token.permissions = [];
            token.roleId = null;
            token.roleSlug = null;
          }
          // Always invalidate realtime credentials on session refresh
          token.realtimeAccessToken = undefined;
          token.realtimeAccessTokenExpiresAt = undefined;
          token.lastSessionRefresh = Date.now();
        }
      } catch (err) {
        console.error("Không thể refresh session:", err);
      }

      const realtimeTokenExpiresAt = typeof token.realtimeAccessTokenExpiresAt === 'number'
        ? token.realtimeAccessTokenExpiresAt
        : 0;
      if (
        !token.realtimeAccessToken ||
        realtimeTokenExpiresAt < Date.now() + 5 * 60 * 1000
      ) {
        const credentials = createRealtimeCredentials(
          Number(token.id),
          Array.isArray(token.permissions) ? token.permissions : [],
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
