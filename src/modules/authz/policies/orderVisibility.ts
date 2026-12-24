import "server-only";
import type { Actor } from "../domain/actor";
import { hasPermission } from "../domain/actor";
import { AUTHZ_PERMISSIONS } from "../domain/permissions";
import { PERMISSIONS } from "@/permissions/registry";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { resolveOrderScope, compileOrderScopeWhere } from "@/lib/authorization/scopes/order-scope.server";
import { compileProductionScopeWhere } from "@/lib/authorization/scopes/production-scope.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

/**
 * Compatibility adapter cho các query order đang cần Prisma `where` hoặc boolean
 * row-access theo API cũ.
 *
 * `buildOrderVisibilityWhere()` đã delegate sang scope resolver mới. Ngược lại,
 * `canActorAccessOrder()` vẫn giữ branch theo `roleSlug` để bảo toàn behavior cũ;
 * không dùng hàm boolean này để định nghĩa policy mới.
 */

/**
 * Tạo Prisma `where` giới hạn order theo semantics list hoặc detail.
 *
 * List cho phép grant `UNASSIGNED` phục vụ delivery queue và ghép thêm phạm vi
 * stage sản xuất cho các role như Thu mua / Kho (không còn `order:view:entire`);
 * detail cố ý không cho grant `UNASSIGNED` để người giao không mở trực tiếp
 * order chưa nhận.
 *
 * @param actor Actor mới nhất của request.
 * @param view `detail` dùng scope detail; bỏ trống hoặc `list` dùng scope list.
 */
export function buildOrderVisibilityWhere(
  actor: Actor,
  view?: 'list' | 'detail'
): Record<string, unknown> {
  const compatible = view === "detail"
    ? ["ALL", "CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR"] as const
    : ["ALL", "CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR", "UNASSIGNED"] as const;
  const action = view === "detail" ? BUSINESS_ACTIONS.ORDER.DETAIL_VIEW : BUSINESS_ACTIONS.ORDER.LIST_VIEW;
  const scope = resolveOrderScope(actor, compatible, action);
  const orderWhere = compileOrderScopeWhere(actor, scope);

  if (view === "detail" || scope.kind !== "order") {
    return orderWhere;
  }

  const productionDecision = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PRODUCTION.VIEW_QUEUE, {
    kind: "queue",
  });
  if (
    !productionDecision.allowed ||
    productionDecision.scope.kind !== "production" ||
    !productionDecision.scope.activeStages?.length
  ) {
    return orderWhere;
  }

  const productionWhere = compileProductionScopeWhere(actor, productionDecision.scope);
  if (Array.isArray(orderWhere.OR)) {
    return { OR: [...orderWhere.OR, productionWhere] };
  }
  return { OR: [orderWhere, productionWhere] };
}

/**
 * Legacy boolean check xem actor có quan hệ truy cập một order hay không.
 *
 * Hàm giữ behavior theo role `sales`/`delivery` và cho delivery thấy cả order chưa
 * gán; semantics này không hoàn toàn giống action-scoped detail của kernel mới.
 * Chỉ giữ cho characterization/adapter cũ, không mở rộng call site mới.
 */
export function canActorAccessOrder(
  actor: Actor,
  order: { createdById: number; deliveryPersonId: number | null },
): boolean {
  if (
    hasPermission(actor, AUTHZ_PERMISSIONS.ORDER.VIEW_ENTIRE) ||
    hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
  ) {
    return true;
  }
  if (actor.roleSlug === 'sales') return order.createdById === actor.id;
  if (actor.roleSlug === 'delivery') {
    return order.deliveryPersonId === actor.id || order.deliveryPersonId === null;
  }
  if (order.createdById === actor.id) return true;
  if (order.deliveryPersonId === actor.id) return true;
  return false;
}
