import { PERMISSIONS } from "@/permissions/registry";

/**
 * Alias permission của compatibility layer cũ.
 *
 * Canonical code vẫn nằm ở `src/permissions/registry.ts`; object này chỉ giữ tên
 * import cũ cho các query/policy chưa được dọn hết. Không thêm mapping business
 * action mới tại đây—mapping chuẩn phải đặt trong `BUSINESS_POLICY_REGISTRY`.
 */
export const AUTHZ_PERMISSIONS = {
  ORDER: {
    /** Cho phép scope toàn bộ order trong các action tương thích. */
    VIEW_ENTIRE: PERMISSIONS.ORDER.VIEW_ENTIRE,
    /** Cho phép sửa nhóm thông tin cơ bản của order. */
    UPDATE_BASIC: PERMISSIONS.ORDER.UPDATE_BASIC,
  },
} as const;
