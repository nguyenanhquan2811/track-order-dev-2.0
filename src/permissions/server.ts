import { hasPermission } from "./guards";
import { PermissionCode } from "./registry";

/**
 * Rào chắn bảo mật phía Server.
 * Chạy trên Server Components hoặc Server Actions để chặn lập tức truy cập trái phép.
 * Nếu không đủ quyền hạn, hàm sẽ ném lỗi "FORBIDDEN" để kích hoạt Error Boundary (hiển thị UI 403 Forbidden).
 * @param session Phiên đăng nhập (Session) lấy từ hàm auth() phía Server
 * @param code Mã quyền bắt buộc phải có để thực hiện hành động
 */
export function requirePermission(session: any, code: PermissionCode): void {

    if (!code) {
        throw new Error("code required!!!");
        // return;
    }

    if (!session || !session.user) {
        throw new Error("UNAUTHORIZED");
    }

    //  lấy danh sách phân quyền của user thông qua session từ middleware
    const permissions = session.user.permissions || undefined;

    // nếu không có quyền thì ném lỗi "FORBIDDEN" 
    if (!hasPermission(permissions, code)) {
        throw new Error(`"FORBIDDEN" \n|| lack permission: ${code} `);
    }
}