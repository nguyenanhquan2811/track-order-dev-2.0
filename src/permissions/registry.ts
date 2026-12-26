/**
 * Canonical catalog của permission code thấp tầng.
 *
 * Các chuỗi này phải khớp dữ liệu bảng `permissions`, seed và các protocol/RLS có
 * liên quan. File chỉ định danh capability thô, không quyết định business flow,
 * row scope hay invariant. Quan hệ `BusinessAction → PermissionRequirement` phải
 * được khai báo tập trung trong `BUSINESS_POLICY_REGISTRY`.
 *
 * `as const` giữ từng value là string literal để TypeScript phát hiện typo và để
 * `PermissionCode` bên dưới trở thành union hữu hạn.
 */
export const PERMISSIONS = {
    /** Đọc/tạo/sửa/xóa order và các phần dữ liệu của order. */
    ORDER: {
        VIEW: "order:view",
        VIEW_ENTIRE: "order:view:entire",
        CREATE: "order:create",
        UPDATE_BASIC: "order:update:basic",
        UPDATE_INFOR: "order:update:infor",
        UPDATE_STATUS: "order:update:status",
        CANCEL: "order:cancel",
        REOPEN: "order:reopen",
        UPDATE_DELIVERY: "order:update:delivery",
        DELETE: "order:delete",
        VIEW_DETAIL: "order:view:detail",
        VIEW_DETAIL_PUBLIC: "order:view:detail:public",
    },
    /** Đọc, cập nhật, duyệt và đối soát thanh toán. */
    PAYMENT: {
        VIEW: "payment:view",
        VIEW_DETAIL: "payment:view:detail",
        UPDATE: "payment:update",
        APPROVE: "payment:approve",
        TRANSACTION_VIEW: "payment:transaction:view",
        TRANSACTION_RAW_VIEW: "payment:transaction:raw:view",
        RECONCILE: "payment:reconcile",
        SETTINGS_VIEW: "payment:settings:view",
        SETTINGS_UPDATE: "payment:settings:update",
    },
    /** Đọc/quản trị tài khoản người dùng. */
    USER: {
        VIEW_LIST: "user:view:list",
        VIEW_DETAIL: "user:view:detail",
        UPDATE: "user:update:infor",
        DELETE: "user:delete",
        RESET_PASSWORD: "user:reset:password",
    },
    /** Theo dõi tiến độ sản xuất đơn hàng. */
    PRODUCTION: {
        VIEW: "production:view",
        DASHBOARD_VIEW: "production:dashboard:view",
        MARK_NO_STOCK: "production:mark_no_stock",
        CREATE_CUT_ORDER: "production:create_cut_order",
        START_CUTTING: "production:start_cutting",
        FINISH_CUTTING: "production:finish_cutting",
        VIEW_SUPPLIERS: "production:view_suppliers",
        CREATE_SUPPLIER: "production:create_supplier",
        START_PULLING: "production:start_pulling",
        UPLOAD_RECEIPT: "production:upload_receipt",
        CONFIRM_WAREHOUSE_RECEIPT: "production:confirm_warehouse_receipt",
    },
    /** Đọc/quản trị role và quan hệ role-permission. */
    ROLE: {
        VIEW_LIST: "role:view:list",
        VIEW_DETAIL: "role:view:detail",
        CREATE: "role:create",
        UPDATE: "role:update",
        DELETE: "role:delete",
    },
    /** Đọc lịch sử thay đổi trạng thái order. */
    AUDIT: {
        ORDER_STATUS_HISTORY_VIEW: "order_status_history:view",
    },
    /** Truy cập các màn hình và thao tác cấu hình cấp hệ thống. */
    SYSTEM_SETTING: {
        VIEW_MANAGE: "system_setting:view_manage",
    },
    /** Quản lý phiếu khiếu nại và điều hướng đơn giao bù/đổi (KN). */
    COMPLAINT: {
        VIEW: "complaint:view",
        CREATE: "complaint:create",
        UPDATE: "complaint:update",
        REVIEW: "complaint:review",
        CLOSE: "complaint:close",
        CANCEL: "complaint:cancel",
    },
} as const;

/**
 * Union của mọi permission code chuẩn mà phiên bản ứng dụng hiện tại hiểu.
 * Dùng type này trong registry/evaluator để không thể khai báo nhầm raw string.
 * Dữ liệu runtime từ DB vẫn giữ `string[]` và được kernel lọc qua union này.
 */
export type PermissionCode =
    | typeof PERMISSIONS.ORDER[keyof typeof PERMISSIONS.ORDER]
    | typeof PERMISSIONS.PAYMENT[keyof typeof PERMISSIONS.PAYMENT]
    | typeof PERMISSIONS.PRODUCTION[keyof typeof PERMISSIONS.PRODUCTION]
    | typeof PERMISSIONS.USER[keyof typeof PERMISSIONS.USER]
    | typeof PERMISSIONS.ROLE[keyof typeof PERMISSIONS.ROLE]
    | typeof PERMISSIONS.AUDIT[keyof typeof PERMISSIONS.AUDIT]
    | typeof PERMISSIONS.SYSTEM_SETTING[keyof typeof PERMISSIONS.SYSTEM_SETTING]
    | typeof PERMISSIONS.COMPLAINT[keyof typeof PERMISSIONS.COMPLAINT];
