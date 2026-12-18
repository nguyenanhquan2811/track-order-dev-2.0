import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "./registry";
import {
  canEditAnyOrderDeliveryField,
  getOrderDeliveryCapabilities,
} from "./orderDeliveryCapabilities";

describe("order delivery capabilities", () => {
  it("gives delivery-only actors access to vehicle information, not coordinator fields", () => {
    const capabilities = getOrderDeliveryCapabilities([
      PERMISSIONS.ORDER.UPDATE_DELIVERY,
      PERMISSIONS.ORDER.UPDATE_STATUS,
    ]);

    expect(capabilities).toEqual({
      canEditAddress: false,
      canEditVehicle: true,
      canEditDispatchNote: false,
      canAssignAnyDriver: false,
    });
    expect(canEditAnyOrderDeliveryField(capabilities)).toBe(true);
  });

  it("lets coordinators with delivery permission manage all delivery fields", () => {
    expect(getOrderDeliveryCapabilities([
      PERMISSIONS.ORDER.UPDATE_INFOR,
      PERMISSIONS.ORDER.UPDATE_DELIVERY,
    ])).toEqual({
      canEditAddress: true,
      canEditVehicle: true,
      canEditDispatchNote: true,
      canAssignAnyDriver: true,
    });
  });

  it("does not expose the driver list from update-infor alone", () => {
    expect(getOrderDeliveryCapabilities([
      PERMISSIONS.ORDER.UPDATE_INFOR,
    ])).toEqual({
      canEditAddress: true,
      canEditVehicle: true,
      canEditDispatchNote: true,
      canAssignAnyDriver: false,
    });
  });
});
