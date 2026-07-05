import { PermissionCode } from "./registry";

/**
 * Kiểm tra xem người dùng có quyền cụ thể nào đó hay không.
 * Hàm này có thể sử dụng ở cả Client Component (đọc quyền từ session.data)
 * và Server Component / Server Action.
 * 
 * @param userPermissions Danh sách mã quyền của user (ví dụ: session.user.permissions)
 * @param code Mã quyền cần kiểm tra (phải thuộc PermissionCode trong registry)
 * @returns boolean
 */
export function hasPermission(
    userPermissions: string[] | undefined,
    code: PermissionCode
): boolean {
    if (!userPermissions) return false;
    return userPermissions.includes(code);
}

