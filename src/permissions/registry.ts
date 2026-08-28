/**
 * Registry chứa toàn bộ các mã quyền (Permission Codes) của hệ thống.
 * Việc tập trung các mã quyền tại đây giúp tăng tính an toàn kiểu dữ liệu (Type-safety),
 * tránh lỗi gõ sai chính tả (typo) khi kiểm tra quyền ở các Component và Server Actions.
 */
export const PERMISSIONS = {
    ORDER: {
        VIEW: "order:view",
        VIEW_ENTIRE: "order:view:entire",
        CREATE: "order:create",
        UPDATE_BASIC: "order:update:basic",
        UPDATE_INFOR: "order:update:infor",
        UPDATE_STATUS: "order:update:status",
        UPDATE_DELIVERY: "order:update:delivery",
        DELETE: "order:delete",
        VIEW_DETAIL: "order:view:detail",
        VIEW_DETAIL_PUBLIC: "order:view:detail:public",
    },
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
    USER: {
        VIEW_LIST: "user:view:list",
        VIEW_DETAIL: "user:view:detail",
        UPDATE: "user:update:infor",
        DELETE: "user:delete",
        RESET_PASSWORD: "user:reset:password",
    },
    ROLE: {
        VIEW_LIST: "role:view:list",
        VIEW_DETAIL: "role:view:detail",
        CREATE: "role:create",
        UPDATE: "role:update",
        DELETE: "role:delete",
    },
    AUDIT: {
        ORDER_STATUS_HISTORY_VIEW: "order_status_history:view",
    },
    SYSTEM_SETTING: {
        VIEW_MANAGE: "system_setting:view_manage",
    },
} as const;

/**
 * Kiểu dữ liệu (type) của một mã quyền hợp lệ trong hệ thống.
 */
export type PermissionCode =
    | typeof PERMISSIONS.ORDER[keyof typeof PERMISSIONS.ORDER]
    | typeof PERMISSIONS.PAYMENT[keyof typeof PERMISSIONS.PAYMENT]
    | typeof PERMISSIONS.USER[keyof typeof PERMISSIONS.USER]
    | typeof PERMISSIONS.ROLE[keyof typeof PERMISSIONS.ROLE]
    | typeof PERMISSIONS.AUDIT[keyof typeof PERMISSIONS.AUDIT]
    | typeof PERMISSIONS.SYSTEM_SETTING[keyof typeof PERMISSIONS.SYSTEM_SETTING];
