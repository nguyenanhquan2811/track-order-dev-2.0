import "server-only";
import { cache } from "react";
import { auth } from "@/infrastructure/auth";
import { prisma } from "@/infrastructure/db";
import type { Actor } from "../domain/actor";
import { ANONYMOUS_ACTOR } from "../domain/actor";

/**
 * Request-memoized actor resolver.
 * Uses React.cache() so multiple calls in the same request return the same object.
 * Re-reads the authorization record from the database so sensitive commands do
 * not trust stale JWT permissions. React.cache keeps this to one DB read per
 * request even when multiple guards are evaluated.
 */
export const getCurrentActor = cache(async (): Promise<Actor> => {
  try {
    const session = await auth();
    if (!session?.user) return ANONYMOUS_ACTOR;
    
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
