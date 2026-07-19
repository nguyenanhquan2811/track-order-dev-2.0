import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/infrastructure/db";
import type { RoleSlug } from "@/types/auth";
import { getUserActiveStatus } from "@/lib/getUserActiveStatus";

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
    // credentials: đăng nhập bằng username/password ( sẽ tự gen)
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
    // maxAge: 30 * 24 * 60 * 60, // 30 ngày (thời gian sống),

    // Sau khoảng thời gian này token sẽ được làm mới tự động khi client
    // thực hiện một request hợp lệ (ví dụ: gọi /api/auth/session).
    // Đặt giá trị nhỏ hơn nếu muốn token cập nhật thường hơn.
    // updateAge: 60 * 60, // 1 giờ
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
        return token;
      }

      const REFRESH_INTERVAL = 5 * 60 * 1000; // 5 phút
      const lastCheck = (token.lastActiveCheck as number) ?? 0;

      if (Date.now() - lastCheck > REFRESH_INTERVAL) {
        try {
          token.active = await getUserActiveStatus(Number(token.id));
          token.lastActiveCheck = Date.now();
        } catch (err) {
          console.error("Không thể refresh status:", err);
        }
      }

      return token;
    },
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
        },
      };
    },
  },
});
