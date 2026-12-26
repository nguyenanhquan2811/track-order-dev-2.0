import "server-only";
import { PERMISSIONS } from "@/permissions/registry";
import type { OrderAuthorizationContext } from "../business-actions";
import type { AuthorizationSubject } from "../subject";
import type { OrderScopeGrant, ResolvedScope } from "../decision";
import type { BusinessAction } from "../business-actions";
import { BUSINESS_ACTIONS } from "../business-actions";

/**
 * Resolver data scope dành riêng cho order.
 *
 * Scope luôn được tính theo action và danh sách compatible grant của policy, không
 * phải thuộc tính toàn cục của actor. Nhờ vậy quyền xem queue order chưa gán không
 * rò sang delete, payment approval hoặc tracking. Các hàm trong file đều thuần,
 * không query DB; query/command chịu trách nhiệm cung cấp subject/context.
 */

/**
 * Hợp nhất permission của subject thành `ResolvedScope` cho action hiện tại.
 *
 * Quy tắc chính:
 * - `VIEW_ENTIRE` hoặc `UPDATE_INFOR` tạo `all` chỉ khi action cho phép grant `ALL`.
 * - List với `ORDER.VIEW` giữ cả quan hệ creator và assignee.
 * - `UPDATE_DELIVERY` tạo assignee scope và chỉ tạo `UNASSIGNED` khi policy action
 *   khai báo grant đó.
 * - Record action cho phép đồng thời creator/assignee giữ cả hai đường quan hệ để
 *   bảo toàn semantics V1, không phụ thuộc thứ tự permission.
 *
 * @param subject Actor cùng tập permission hiện tại.
 * @param compatible Allowlist scope do policy của action khai báo.
 * @param action Action giúp phân biệt semantics list/detail/record.
 */
export function resolveOrderScope(
  subject: AuthorizationSubject,
  compatible: readonly OrderScopeGrant[],
  action?: BusinessAction,
): ResolvedScope {
  if (compatible.length === 0) return { kind: "not_applicable" };
  const allowed = new Set(compatible);
  const grants = new Set<OrderScopeGrant>();
  const isComplaintAction = Boolean(action && action.startsWith("complaint."));
  if (
    allowed.has("ALL") && (
      subject.permissions.includes(PERMISSIONS.ORDER.VIEW_ENTIRE) ||
      subject.permissions.includes(PERMISSIONS.ORDER.UPDATE_INFOR) ||
      (isComplaintAction && subject.permissions.includes(PERMISSIONS.COMPLAINT.REVIEW))
    )
  ) {
    return { kind: "all" };
  }
  const isList = action === BUSINESS_ACTIONS.ORDER.LIST_VIEW;
  const isDetail = action === BUSINESS_ACTIONS.ORDER.DETAIL_VIEW;
  const hasOrderView = subject.permissions.includes(PERMISSIONS.ORDER.VIEW);
  if (allowed.has("CREATED_BY_ACTOR") && (
    subject.permissions.includes(PERMISSIONS.ORDER.CREATE) ||
    (isList && hasOrderView) ||
    (!isList && !isDetail && !allowed.has("ASSIGNED_TO_ACTOR"))
  )) grants.add("CREATED_BY_ACTOR");
  if (allowed.has("ASSIGNED_TO_ACTOR") && (subject.permissions.includes(PERMISSIONS.ORDER.UPDATE_DELIVERY) || (isList && hasOrderView))) grants.add("ASSIGNED_TO_ACTOR");
  if (allowed.has("RELATED_TO_ACTOR")) grants.add("RELATED_TO_ACTOR");
  if (allowed.has("UNASSIGNED") && subject.permissions.includes(PERMISSIONS.ORDER.UPDATE_DELIVERY)) grants.add("UNASSIGNED");
  // Record action cho phép cả hai quan hệ phải giữ hợp của hai đường legacy.
  // Thêm permission mạnh hơn không được vô tình làm mất một quan hệ đã có.
  if (!isList && allowed.has("CREATED_BY_ACTOR") && allowed.has("ASSIGNED_TO_ACTOR")) {
    grants.add("CREATED_BY_ACTOR");
    grants.add("ASSIGNED_TO_ACTOR");
  }
  const canonicalOrder: readonly OrderScopeGrant[] = ["CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR", "RELATED_TO_ACTOR", "UNASSIGNED"];
  return { kind: "order", grants: canonicalOrder.filter((grant) => grants.has(grant)) };
}

/**
 * Kiểm tra một order context có nằm trong scope đã resolve hay không.
 * `not_applicable` và `all` đều không giới hạn record ở bước này; loại đầu nghĩa
 * action không dùng row scope, loại sau nghĩa actor được phép với mọi order.
 */
export function isOrderInResolvedScope(subject: AuthorizationSubject, context: OrderAuthorizationContext, scope: ResolvedScope): boolean {
  if (scope.kind === "not_applicable" || scope.kind === "all") return true;
  return scope.grants.some((grant) => {
    if (grant === "CREATED_BY_ACTOR") return context.createdById === subject.id;
    if (grant === "ASSIGNED_TO_ACTOR") return context.deliveryPersonId === subject.id;
    if (grant === "UNASSIGNED") return context.deliveryPersonId === null;
    return context.createdById === subject.id || context.deliveryPersonId === subject.id;
  });
}

/**
 * Chuyển `ResolvedScope` thành object Prisma `where` để query lọc ngay tại DB.
 *
 * Các grant hẹp được ghép bằng OR. Mảng grant rỗng sinh `{ OR: [] }`, tức không
 * match record nào trong Prisma; đây là hành vi fail closed quan trọng. Caller có
 * thể compose kết quả này với filter nghiệp vụ bằng `AND`.
 */
export function compileOrderScopeWhere(subject: AuthorizationSubject, scope: ResolvedScope): Record<string, unknown> {
  if (scope.kind === "all" || scope.kind === "not_applicable") return {};
  const clauses = scope.grants.map((grant) => {
    if (grant === "CREATED_BY_ACTOR") return { createdById: subject.id };
    if (grant === "ASSIGNED_TO_ACTOR") return { deliveryPersonId: subject.id };
    if (grant === "UNASSIGNED") return { deliveryPersonId: null };
    return { OR: [{ createdById: subject.id }, { deliveryPersonId: subject.id }] };
  });
  return clauses.length === 1 ? clauses[0]! : { OR: clauses };
}
