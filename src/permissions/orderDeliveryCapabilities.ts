import { PERMISSIONS } from "./registry";

/**
 * Capability snapshot dành cho phần UI chỉnh thông tin giao hàng.
 * Mỗi field tách riêng để client chỉ render đúng control server đã cấp.
 */
export interface OrderDeliveryCapabilities {
  /** Có thể sửa địa chỉ giao hàng. */
  canEditAddress: boolean;
  /** Có thể sửa thông tin phương tiện. */
  canEditVehicle: boolean;
  /** Có thể sửa ghi chú điều phối. */
  canEditDispatchNote: boolean;
  /** Có thể chọn/gán bất kỳ người giao, không chỉ nhận order cho chính mình. */
  canAssignAnyDriver: boolean;
}

/**
 * Compatibility resolver suy capability chỉ từ permission code.
 *
 * Hàm không nhận order context nên không thể kiểm tra row scope. UI production
 * hiện nên nhận capability được server resolve qua business action trên order cụ
 * thể; Server Action luôn phải kiểm tra lại target trước khi ghi.
 */
export function getOrderDeliveryCapabilities(
  permissions: readonly string[] | undefined,
): OrderDeliveryCapabilities {
  const values = permissions ?? [];
  const canUpdateInfor = values.includes(PERMISSIONS.ORDER.UPDATE_INFOR);
  const canUpdateDelivery = values.includes(PERMISSIONS.ORDER.UPDATE_DELIVERY);
  const canViewEntire = values.includes(PERMISSIONS.ORDER.VIEW_ENTIRE);

  return {
    canEditAddress: canUpdateInfor,
    canEditVehicle: canUpdateInfor || canUpdateDelivery,
    canEditDispatchNote: canUpdateInfor,
    canAssignAnyDriver: canUpdateDelivery && (canUpdateInfor || canViewEntire),
  };
}

/**
 * Gộp field-level capability thành một cờ presentation cho container/form.
 * Hàm chỉ trả lời có nên hiện khu vực chỉnh giao hàng hay không; từng control vẫn
 * phải dùng cờ riêng và mutation vẫn phải authorize lại ở server.
 */
export function canEditAnyOrderDeliveryField(
  capabilities: OrderDeliveryCapabilities,
): boolean {
  return capabilities.canEditAddress ||
    capabilities.canEditVehicle ||
    capabilities.canEditDispatchNote ||
    capabilities.canAssignAnyDriver;
}
