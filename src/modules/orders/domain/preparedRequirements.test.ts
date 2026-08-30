import { describe, expect, it } from "vitest";
import { OrderDelivery } from "@prisma/client";
import { getMissingPreparedRequirements } from "./preparedRequirements";

describe("prepared delivery requirements", () => {
  it("requires address, vehicle and driver for delivery orders", () => {
    expect(getMissingPreparedRequirements(OrderDelivery.DELIVERY, {
      deliveryAddress: null,
      vehicleInfo: "   ",
      deliveryPersonId: null,
    })).toEqual(["deliveryAddress", "vehicleInfo", "deliveryPersonId"]);
  });

  it("accepts a delivery order after vehicle information is saved", () => {
    expect(getMissingPreparedRequirements(OrderDelivery.DELIVERY, {
      deliveryAddress: "123 Nguyễn Văn A",
      vehicleInfo: "51A-12345 / xe tải",
      deliveryPersonId: 9,
    })).toEqual([]);
  });

  it("does not require address or vehicle for self pickup", () => {
    expect(getMissingPreparedRequirements(OrderDelivery.SELF_PICKUP, {
      deliveryAddress: null,
      vehicleInfo: null,
      deliveryPersonId: 9,
    })).toEqual([]);
  });
});
