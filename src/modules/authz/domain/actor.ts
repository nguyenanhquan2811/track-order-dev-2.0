export interface Actor {
  id: number;
  name: string;
  phone: string;
  roleId: number | null;
  roleSlug: string | null;
  permissions: string[];
  isActive: boolean;
  /** Có trên actor đã xác thực; optional để các policy thuần không phụ thuộc session. */
  sessionVersion?: number;
  /** Version của role/permission hiện tại, dùng để rotate authorization claims. */
  authorizationVersion?: number;
}

/**
 * Null-object actor for unauthenticated or failed auth.
 * All permission checks against this actor MUST fail.
 */
export const ANONYMOUS_ACTOR: Actor = {
  id: 0,
  name: '',
  phone: '',
  roleId: null,
  roleSlug: null,
  permissions: [],
  isActive: false,
  sessionVersion: undefined,
  authorizationVersion: undefined,
};

export function isAuthenticated(actor: Actor): boolean {
  return actor.id !== 0 && actor.isActive;
}

export function hasPermission(actor: Actor, permission: string): boolean {
  return actor.isActive && actor.permissions.includes(permission);
}

export function hasAnyPermission(actor: Actor, permissions: string[]): boolean {
  return actor.isActive && permissions.some(p => actor.permissions.includes(p));
}
