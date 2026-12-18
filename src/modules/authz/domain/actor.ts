/**
 * Actor đầy đủ ở tầng ứng dụng.
 *
 * Type này bổ sung thông tin hiển thị/session lên trên `AuthorizationSubject` tối
 * thiểu của kernel. Nhờ structural typing, `Actor` có thể truyền trực tiếp vào
 * `authorizeBusinessAction()` mà `src/lib/authorization` không cần import ngược
 * module authz và tạo dependency cycle.
 */
export interface Actor {
  /** ID user; ID `0` được dùng riêng cho `ANONYMOUS_ACTOR`. */
  id: number;
  /** Tên hiển thị của user đã xác thực. */
  name: string;
  /** Số điện thoại đăng nhập/hiển thị. */
  phone: string;
  /** ID role hiện tại; `null` nếu user chưa có role. */
  roleId: number | null;
  /** Slug role dùng cho một số invariant/compatibility rule đặc biệt. */
  roleSlug: string | null;
  /** Permission code được resolve từ quan hệ Role → RolePermission → Permission. */
  permissions: string[];
  /** Account còn được phép sử dụng hệ thống hay không. */
  isActive: boolean;
  /** Version credential/session để thu hồi cứng phiên cũ khi cần. */
  sessionVersion?: number;
  /** Version role/permission, dùng để refresh JWT và rotate realtime claims. */
  authorizationVersion?: number;
}

/**
 * Null-object cho request chưa xác thực, user inactive/mất role hoặc lỗi đọc DB.
 * ID `0`, `isActive = false` và permission rỗng bảo đảm mọi check đều fail closed
 * mà caller không phải xử lý `null` ở mỗi bước.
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

/** Actor chỉ hợp lệ khi có ID thật và account đang active. */
export function isAuthenticated(actor: Actor): boolean {
  return actor.id !== 0 && actor.isActive;
}

/**
 * Helper permission trực tiếp của compatibility layer.
 * Code production mới nên ưu tiên business action để không bỏ qua scope/invariant.
 */
export function hasPermission(actor: Actor, permission: string): boolean {
  return actor.isActive && actor.permissions.includes(permission);
}

/**
 * Helper OR nhiều permission của compatibility layer.
 * Hàm vẫn yêu cầu actor active nhưng không áp business scope hoặc invariant.
 */
export function hasAnyPermission(actor: Actor, permissions: string[]): boolean {
  return actor.isActive && permissions.some(p => actor.permissions.includes(p));
}
