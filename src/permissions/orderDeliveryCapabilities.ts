import { PERMISSIONS } from "./registry";

export interface OrderDeliveryCapabilities {
  canEditAddress: boolean;
  canEditVehicle: boolean;
  canEditDispatchNote: boolean;
  canAssignAnyDriver: boolean;
}

/**
 * Presentation/query capabilities derived from permission codes only.
 * Server commands must still enforce row scope against the concrete order.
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

export function canEditAnyOrderDeliveryField(
  capabilities: OrderDeliveryCapabilities,
): boolean {
  return capabilities.canEditAddress ||
    capabilities.canEditVehicle ||
    capabilities.canEditDispatchNote ||
    capabilities.canAssignAnyDriver;
}
