import "server-only";
import { getCurrentActor } from "./getCurrentActor";
import { hasPermission, isAuthenticated } from "../domain/actor";
import type { Actor } from "../domain/actor";

export class AuthorizationError extends Error {
  constructor(
    message: string,
    public readonly code: 'UNAUTHENTICATED' | 'UNAUTHORIZED' | 'INACTIVE' | 'REVOKED',
    public readonly actor?: Actor,
  ) {
    super(message);
    this.name = 'AuthorizationError';
  }
}

/**
 * Require an authenticated, active actor.
 * Returns the actor or throws AuthorizationError (fail-closed).
 */
export async function requireActor(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!isAuthenticated(actor)) {
    throw new AuthorizationError(
      'Bạn không có quyền truy cập trang này.',
      actor.id === 0 ? 'UNAUTHENTICATED' : 'INACTIVE',
      actor,
    );
  }
  return actor;
}

/**
 * Require a specific permission. Fail-closed.
 */
export async function requirePermissionV2(permission: string): Promise<Actor> {
  const actor = await requireActor();
  if (!hasPermission(actor, permission)) {
    throw new AuthorizationError(
      `Bạn không có quyền thực hiện hành động này.`,
      'UNAUTHORIZED',
      actor,
    );
  }
  return actor;
}
