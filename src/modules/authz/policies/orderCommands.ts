import "server-only";
import type { Actor } from "../domain/actor";
import { hasPermission } from "../domain/actor";
import { canActorAccessOrder } from "./orderVisibility";
import { PERMISSIONS, type PermissionCode } from "@/permissions/registry";

/**
 * Compatibility policy của order command trước business-action kernel.
 *
 * Các hàm/types trong file được giữ để test parity và hỗ trợ call site legacy.
 * Chúng diễn giải permission trực tiếp nên không phải nơi thêm rule mới. Policy
 * production mới phải được khai báo trong `BUSINESS_POLICY_REGISTRY` và đánh giá
 * qua `authorizeBusinessAction()`.
 */

/** Snapshot order tối thiểu theo contract của policy legacy. */
interface OrderContext {
  /** User tạo order. */
  createdById: number;
  /** Người giao hiện tại, hoặc `null` nếu chưa gán. */
  deliveryPersonId: number | null;
  /** Trạng thái order hiện tại. */
  orderStatus: string;
  /** Trạng thái thanh toán hiện tại. */
  paymentStatus: string;
}

/** Kết quả gọn của policy legacy; `reason` là thông báo an toàn cho caller. */
interface AuthorizationResult {
  allowed: boolean;
  reason?: string;
}

/** Các field giao hàng có thể xuất hiện trong một patch legacy. */
interface DeliveryInfoPatch {
  /** Địa chỉ giao hàng, thuộc quyền điều phối. */
  deliveryAddress?: string | null;
  /** Thông tin xe, có thể do điều phối hoặc người giao phụ trách. */
  vehicleInfo?: string | null;
  /** Ghi chú điều phối, thuộc quyền điều phối. */
  dispatchNote?: string | null;
}

/**
 * Kiểm tra một permission trực tiếp, row access legacy và ownership đặc biệt của
 * `ORDER.UPDATE_DELIVERY`.
 *
 * Đây không phải centralized business-action evaluator: caller phải tự chọn
 * permission code, vì vậy code mới không nên gọi hàm này.
 */
export function authorizeOrderCommand(
  actor: Actor,
  requiredPermission: PermissionCode,
  order: OrderContext,
): AuthorizationResult {
  // 1. Actor phải có permission code mà caller yêu cầu.
  if (!hasPermission(actor, requiredPermission)) {
    return { allowed: false, reason: "Bạn không có quyền thực hiện thao tác này." };
  }

  // 2. Order phải nằm trong phạm vi truy cập legacy của actor.
  if (!canActorAccessOrder(actor, order)) {
    return { allowed: false, reason: "Bạn không có quyền truy cập đơn hàng này." };
  }

  // 3. Người giao thường chỉ claim order trống hoặc thao tác order đang gán mình.
  switch (requiredPermission) {
    case PERMISSIONS.ORDER.UPDATE_DELIVERY:
      // Quyền global/điều phối được phép vượt giới hạn assignment legacy này.
      if (
        !hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE) &&
        !hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
      ) {
        if (order.deliveryPersonId !== null && order.deliveryPersonId !== actor.id) {
          return { allowed: false, reason: "Không thể phân công lại đơn hàng đang được giao cho người khác." };
        }
      }
      break;
  }

  return { allowed: true };
}

/**
 * Phân loại field trong patch giao hàng rồi dùng legacy order-command check.
 *
 * Address/dispatch note cần `UPDATE_INFOR`. Vehicle dùng `UPDATE_INFOR` nếu có,
 * nếu không thì cho phép `UPDATE_DELIVERY` trong row scope. Patch nhiều field chỉ
 * allow khi từng nhóm field liên quan đều vượt qua check.
 */
export function authorizeOrderDeliveryInfoPatch(
  actor: Actor,
  order: OrderContext,
  patch: DeliveryInfoPatch,
): AuthorizationResult {
  const hasCoordinatorFields =
    patch.deliveryAddress !== undefined || patch.dispatchNote !== undefined;

  if (hasCoordinatorFields) {
    const authorization = authorizeOrderCommand(actor, PERMISSIONS.ORDER.UPDATE_INFOR, order);
    if (!authorization.allowed) return authorization;
  }

  if (patch.vehicleInfo !== undefined) {
    const requiredPermission = hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR)
      ? PERMISSIONS.ORDER.UPDATE_INFOR
      : PERMISSIONS.ORDER.UPDATE_DELIVERY;
    const authorization = authorizeOrderCommand(actor, requiredPermission, order);
    if (!authorization.allowed) return authorization;
  }

  return { allowed: true };
}

/**
 * Ma trận permission + row scope legacy cho chuyển trạng thái order.
 *
 * Hàm không kiểm tra transition có hợp lệ về state machine hay không; caller phải
 * làm phần đó riêng. `STATUS_TRANSITION`/`STATUS_REOPEN` của kernel mới là nguồn
 * quyết định production và giữ parity với các nhánh quan trọng trong hàm này.
 */
export function authorizeOrderStatusTransition(
  actor: Actor,
  order: OrderContext,
  toStatus: string,
): AuthorizationResult {
  if (!canActorAccessOrder(actor, order)) {
    return { allowed: false, reason: "Bạn không có quyền truy cập đơn hàng này." };
  }

  if (toStatus === "CANCELLED") {
    if (!hasPermission(actor, PERMISSIONS.ORDER.CANCEL)) {
      return { allowed: false, reason: "Bạn không có quyền hủy đơn hàng này." };
    }
    return { allowed: true };
  }

  if (order.orderStatus === "CANCELLED" && toStatus === "CREATED") {
    return (
      (hasPermission(actor, PERMISSIONS.ORDER.CREATE) && actor.id === order.createdById) ||
      (hasPermission(actor, PERMISSIONS.ORDER.REOPEN) &&
        (actor.id === order.createdById || hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR) ||
          hasPermission(actor, PERMISSIONS.ORDER.VIEW_ENTIRE)))
    )
      ? { allowed: true }
      : { allowed: false, reason: "Bạn không có quyền mở lại đơn hàng này." };
  }

  if (!hasPermission(actor, PERMISSIONS.ORDER.UPDATE_STATUS)) {
    return { allowed: false, reason: "Bạn không có quyền cập nhật trạng thái đơn hàng." };
  }

  const needsDeliveryPermission = order.orderStatus === "PREPARED" || order.orderStatus === "DELIVERING";
  const hasCompanionPermission = needsDeliveryPermission
    ? hasPermission(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY)
    : hasPermission(actor, PERMISSIONS.ORDER.UPDATE_INFOR) ||
    hasPermission(actor, PERMISSIONS.ORDER.UPDATE_DELIVERY);
  if (!hasCompanionPermission) {
    return {
      allowed: false,
      reason: needsDeliveryPermission
        ? "Bạn không có quyền cập nhật thông tin giao hàng."
        : "Bạn không có quyền cập nhật thông tin đơn hàng hoặc giao hàng.",
    };
  }

  return { allowed: true };
}
