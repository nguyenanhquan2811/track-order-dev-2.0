import { OrderDelivery } from "@prisma/client";

export type PreparedRequirement =
  | "deliveryAddress"
  | "vehicleInfo"
  | "deliveryPersonId";

export interface PreparedDeliverySnapshot {
  deliveryAddress: string | null | undefined;
  vehicleInfo: string | null | undefined;
  deliveryPersonId: number | null | undefined;
}

export const PREPARED_REQUIREMENT_LABELS: Record<PreparedRequirement, string> = {
  deliveryAddress: "địa chỉ giao hàng",
  vehicleInfo: "thông tin xe giao",
  deliveryPersonId: "người phụ trách giao hàng",
};

export function getMissingPreparedRequirements(
  orderDelivery: OrderDelivery,
  snapshot: PreparedDeliverySnapshot,
): PreparedRequirement[] {
  const missing: PreparedRequirement[] = [];

  if (orderDelivery === OrderDelivery.DELIVERY) {
    if (!snapshot.deliveryAddress?.trim()) missing.push("deliveryAddress");
    if (!snapshot.vehicleInfo?.trim()) missing.push("vehicleInfo");
  }

  if (!snapshot.deliveryPersonId) missing.push("deliveryPersonId");
  return missing;
}
