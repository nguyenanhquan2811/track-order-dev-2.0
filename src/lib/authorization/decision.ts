import type { PermissionCode } from "@/permissions/registry";
import type { BusinessAction, ProductionStage, ProductionTrack } from "./business-actions";

/**
 * Mã nguyên nhân deny ổn định để server log, test hoặc adapter chuyển thành lỗi
 * phù hợp. Không nên hiển thị trực tiếp permission/mã nội bộ này cho end user.
 */
export type AuthorizationReasonCode =
    /** Không có subject hoặc subject dùng ID anonymous (`0`). */
    "UNAUTHENTICATED"
    /** Subject tồn tại nhưng account đã bị vô hiệu hóa. */
    | "INACTIVE"
    /** Subject thiếu requirement `allOf`/`anyOf`/`allOfAny` của action. */
    | "MISSING_PERMISSION"
    /** Có action permission nhưng record không thuộc data scope đã resolve. */
    | "OUT_OF_SCOPE"
    /** Vi phạm ownership hoặc luật nghiệp vụ không permission nào ghi đè được. */
    | "INVARIANT_FAILED"
    /** Caller không cung cấp context cần để ra quyết định an toàn. */
    | "INCOMPLETE_CONTEXT"
    /** Action không có policy runtime; nhánh phòng thủ dù registry đã exhaustive. */
    | "POLICY_ERROR";

/**
 * Các grant nguyên tử mô tả phạm vi order mà một action cho phép tham gia.
 * Grant chỉ có nghĩa trong policy của action hiện tại, không phải scope toàn cục
 * gắn vĩnh viễn với actor.
 */
export type OrderScopeGrant =
    /** Mọi order. */
    "ALL" |
    /** Order có `createdById` bằng ID actor. */
    "CREATED_BY_ACTOR" |
    /** Order có `deliveryPersonId` bằng ID actor. */
    "ASSIGNED_TO_ACTOR" |
    /** Order chưa có người giao (`deliveryPersonId = null`). */
    "UNASSIGNED" |
    /** Alias quan hệ: actor là creator hoặc assignee. */
    "RELATED_TO_ACTOR";

/**
 * Scope đã được normalize từ permission của subject và compatible grant của
 * action. `not_applicable` khác `all`: loại đầu nghĩa action không có row scope,
 * loại sau nghĩa action có row scope nhưng actor được phép trên mọi record.
 */
export type ResolvedScope =
    { kind: "not_applicable" } |
    { kind: "all" } |
    { kind: "order"; grants: readonly OrderScopeGrant[] } |
    {
        kind: "production";
        grants: readonly ProductionScopeGrant[];
        activeStages?: readonly ProductionStage[];
        cutOrderTrack?: ProductionTrack;
    };

export type ProductionScopeGrant = "ALL" | "CREATED_BY_ACTOR" | "ASSIGNED_TO_ACTOR";

/**
 * Kết quả duy nhất của authorization kernel cho một action.
 *
 * `matchedPermissions` là các code hợp lệ mà subject sở hữu, phục vụ audit/debug;
 * nó không có nghĩa mọi code trong mảng đều là requirement trực tiếp của action.
 * `reasonCode` chỉ xuất hiện khi deny. UI thường chỉ nhận boolean capability thay
 * vì toàn bộ decision để không làm rò chi tiết policy.
 */
export type AuthorizationDecision<A extends BusinessAction = BusinessAction> =
    {
        action: A;
        allowed: boolean;
        reasonCode?: AuthorizationReasonCode;
        matchedPermissions: readonly PermissionCode[];
        scope: ResolvedScope
    };
