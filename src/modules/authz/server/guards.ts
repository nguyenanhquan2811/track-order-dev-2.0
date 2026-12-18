import "server-only";
import { getCurrentActor } from "./getCurrentActor";
import { hasPermission, isAuthenticated } from "../domain/actor";
import type { Actor } from "../domain/actor";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import type { BusinessAction, BusinessActionContextMap } from "@/lib/authorization/business-actions";

/**
 * Lỗi chuẩn tại adapter authz để page, Route Handler và Server Action phân biệt
 * lỗi xác thực/phân quyền với lỗi nghiệp vụ khác mà không lộ permission code.
 */
export class AuthorizationError extends Error {
  /**
   * @param message Thông báo an toàn cho user/log adapter.
   * @param code Nhóm lỗi ở boundary; khác reason code chi tiết của kernel.
   * @param actor Actor gây ra decision, nếu đã resolve được.
   */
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
 * Load actor mới nhất và yêu cầu actor đã xác thực, active, có role hợp lệ.
 * Trả actor để caller dùng tiếp; nếu không hợp lệ sẽ throw `AuthorizationError`
 * theo nguyên tắc fail closed.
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
 * Guard permission code trực tiếp của compatibility API V2.
 *
 * Hàm không biết business action, order scope hoặc invariant target. Call site
 * mới không nên dùng nó cho authorization nghiệp vụ; hãy dùng
 * `requireBusinessActionV1()` để đi qua centralized registry.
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

/**
 * Boundary chuẩn cho page/query/action cần tự load actor và bắt buộc một business
 * action phải được phép.
 *
 * Hàm kết hợp `requireActor()` với authorization kernel. Generic liên kết action
 * và context ở compile time. Khi deny, decision nội bộ được chuyển thành thông báo
 * chung để không lộ policy; caller có thể bắt `AuthorizationError` và map sang
 * HTTP/UI phù hợp. Mutation vẫn phải gọi guard/evaluator trên target mới nhất,
 * không tin capability boolean gửi ngược từ client.
 */
export async function requireBusinessActionV1<A extends BusinessAction>(
  action: A,
  context: BusinessActionContextMap[A],
): Promise<Actor> {
  const actor = await requireActor();
  const decision = authorizeBusinessAction(actor, action, context);
  if (!decision.allowed) {
    throw new AuthorizationError("Bạn không có quyền thực hiện hành động này.", "UNAUTHORIZED", actor);
  }
  return actor;
}
