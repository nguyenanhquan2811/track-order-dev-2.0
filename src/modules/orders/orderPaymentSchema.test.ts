import { describe, expect, it } from "vitest";
import { OrderDelivery, OrderType, PaymentStatus } from "@prisma/client";
import { createOrderSchema } from "./schema";

const base = {
  orderCode: "BH12345",
  customerName: "Khách hàng",
  orderType: OrderType.NORMAL4,
  orderDelivery: OrderDelivery.DELIVERY,
  paymentStatus: PaymentStatus.NOT_CONFIRMED,
  salesNote: null,
};

describe("order amount contract", () => {
  it("allows every order to omit amount and validates an amount when provided", () => {
    expect(createOrderSchema.safeParse(base).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...base, totalAmount: null }).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...base, totalAmount: "50000000" }).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...base, totalAmount: 50_000_000 }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...base, totalAmount: "0" }).success).toBe(false);
  });

  it("allows CASH to omit amount or retain a positive amount", () => {
    expect(createOrderSchema.safeParse({ ...base, paymentStatus: PaymentStatus.CASH, totalAmount: null }).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...base, paymentStatus: PaymentStatus.CASH, totalAmount: "100000" }).success).toBe(true);
  });

  it("requires BH plus exactly 5 digits for new orders", () => {
    for (const orderCode of ["BH00000", "BH12345", "BH99999", " BH12345 "]) {
      expect(createOrderSchema.safeParse({ ...base, orderCode, totalAmount: "1" }).success).toBe(true);
    }
    for (const orderCode of ["BH12", "BH123", "BH1234", "BH123456", "bh12345", "BH12A45"]) {
      expect(createOrderSchema.safeParse({ ...base, orderCode, totalAmount: "1" }).success).toBe(false);
    }
  });
});
