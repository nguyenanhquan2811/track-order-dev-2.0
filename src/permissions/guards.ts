import { PermissionCode } from "./registry";

/**
 * Compatibility helper kiểm tra trực tiếp một permission code trong mảng.
 *
 * Hàm không biết actor active, business action, row scope hoặc invariant. Vì vậy
 * nó chỉ phù hợp với code legacy/presentation đã được inventory; authorization
 * production mới phải dùng centralized business-action kernel. Đặc biệt không
 * dùng boolean từ hàm này làm bảo vệ duy nhất cho Server Action.
 *
 * @param userPermissions Danh sách permission runtime, có thể chưa tồn tại.
 * @param code Permission code chuẩn cần tìm.
 * @returns `true` khi mảng tồn tại và chứa đúng code.
 */
export function hasPermission(
    userPermissions: string[] | undefined,
    code: PermissionCode
): boolean {
    if (!userPermissions) return false;
    return userPermissions.includes(code);
}
