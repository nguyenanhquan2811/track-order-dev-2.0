/**
 * Public facade của module authz.
 *
 * Call site tầng ứng dụng import actor/guard/compatibility policy từ đây thay vì
 * biết cấu trúc thư mục nội bộ. Authorization kernel mới sống độc lập trong
 * `src/lib/authorization`; facade chỉ nối kernel với session/DB qua guard.
 */

// Domain actor và helper permission legacy.
export { type Actor, ANONYMOUS_ACTOR, isAuthenticated, hasPermission, hasAnyPermission } from './domain/actor';
export { AUTHZ_PERMISSIONS } from './domain/permissions';
// Server boundary: load actor, throw lỗi và yêu cầu business action.
export { requireActor, requirePermissionV2, AuthorizationError } from './server/guards';
export { getCurrentActor } from './server/getCurrentActor';
// Compatibility policies cho order; code mới ưu tiên kernel business action.
export { buildOrderVisibilityWhere, canActorAccessOrder } from './policies/orderVisibility';
export { authorizeOrderCommand } from './policies/orderCommands';
export { requireBusinessActionV1 } from './server/guards';
