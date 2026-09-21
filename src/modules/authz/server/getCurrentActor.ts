import "server-only";
import { cache } from "react";
import { getServerSession } from "@/infrastructure/getServerSession";
import { prisma } from "@/infrastructure/db";
import type { Actor } from "../domain/actor";
import { ANONYMOUS_ACTOR } from "../domain/actor";

/**
 * Adapter server biến Auth.js session thành `Actor` mới nhất cho authorization.
 *
 * Luồng xử lý:
 * 1. Dùng `getServerSession()` xác nhận request có session và lấy user ID.
 * 2. Dùng ID đó đọc lại trạng thái, role và permission trực tiếp từ database.
 * 3. Trả `ANONYMOUS_ACTOR` nếu mất session, user không tồn tại/inactive/mất role,
 *    hoặc DB/auth phát sinh lỗi.
 *
 * Việc đọc lại DB giúp command nhạy cảm không tin permission JWT có thể đã cũ.
 * `React.cache()` chia sẻ snapshot trong cùng một RSC render. Ngoài RSC,
 * mỗi lần gọi vẫn xác minh session và đọc actor từ database như bình thường.
 */
export const getCurrentActor = cache(async (): Promise<Actor> => {
  try {
    const session = await getServerSession();
    if (!session?.user) return ANONYMOUS_ACTOR;
    
    // Session chỉ cung cấp identity để lookup; permission trả về luôn lấy từ DB.
    const sessionUser = session.user;
    const user = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: {
        id: true,
        name: true,
        phone_number: true,
        isActive: true,
        roleId: true,
        sessionVersion: true,
        authorizationVersion: true,
        role: {
          select: {
            slug: true,
            rolePermissions: {
              select: { permission: { select: { code: true } } },
            },
          },
        },
      },
    });

    // User không có role không có tập permission hợp lệ nên cũng fail closed.
    if (!user || !user.isActive || !user.role) return ANONYMOUS_ACTOR;

    return {
      id: user.id,
      name: user.name,
      phone: user.phone_number,
      roleId: user.roleId,
      roleSlug: user.role.slug,
      permissions: user.role.rolePermissions.map(({ permission }) => permission.code),
      isActive: user.isActive,
      sessionVersion: user.sessionVersion,
      authorizationVersion: user.authorizationVersion,
    };
  } catch {
    return ANONYMOUS_ACTOR;
  }
});
