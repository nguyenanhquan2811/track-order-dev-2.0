import { describe, expect, it } from "vitest";
import { PERMISSIONS as P } from "@/permissions/registry";
import { resolveOrderListColumns } from "@/lib/authorization/resolve-order-list-columns.server";
import { ORDER_COLUMN_KEYS } from "@/modules/orders/tableColumns";
import type { AuthorizationSubject } from "@/lib/authorization/subject";

const subject = (roleSlug: string, permissions: string[]): AuthorizationSubject => ({
  id: 10,
  roleSlug,
  permissions,
  isActive: true,
});

describe("resolveOrderListColumns", () => {
  it("gives admin and accountant (order:view:entire) all 16 columns", () => {
    const admin = subject("admin", Object.values(P).flatMap((g) => Object.values(g)));
    const accountant = subject("accountant", [P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW, P.PAYMENT.VIEW]);
    expect(resolveOrderListColumns(admin)).toEqual({
      allowedColumns: [...ORDER_COLUMN_KEYS],
      canViewDeliveryAddress: true,
    });
    expect(resolveOrderListColumns(accountant)).toEqual({
      allowedColumns: [...ORDER_COLUMN_KEYS],
      canViewDeliveryAddress: true,
    });
  });

  it("shows notes, delivery info, payment, createdAt, and production columns for sales", () => {
    const sales = subject("sales", [
      P.ORDER.VIEW,
      P.ORDER.CREATE,
      P.ORDER.UPDATE_BASIC,
      P.PAYMENT.VIEW,
      P.PRODUCTION.VIEW,
    ]);
    expect(resolveOrderListColumns(sales).allowedColumns).toEqual([
      "orderCode",
      "customer",
      "orderStatus",
      "deliveryPerson",
      "slaDeadline",
      "cutOrderText",
      "requestedSlaText",
      "supplier",
      "salesNote",
      "dispatchNote",
      "procurementNote",
      "orderType",
      "orderDelivery",
      "paymentStatus",
      "createdAt",
    ]);
    expect(resolveOrderListColumns(sales).canViewDeliveryAddress).toBe(true);
  });

  it("grants cutOrderText and requestedSlaText via order:create even without production:view", () => {
    const salesNoProd = subject("sales", [P.ORDER.VIEW, P.ORDER.CREATE]);
    const cols = resolveOrderListColumns(salesNoProd).allowedColumns;
    expect(cols).toContain("cutOrderText");
    expect(cols).toContain("requestedSlaText");
    expect(cols).not.toContain("supplier");
  });

  it("shows all notes and delivery fields for delivery without production or payment columns", () => {
    const delivery = subject("delivery", [P.ORDER.VIEW, P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_DELIVERY]);
    expect(resolveOrderListColumns(delivery)).toEqual({
      allowedColumns: [
        "orderCode",
        "customer",
        "orderStatus",
        "deliveryPerson",
        "slaDeadline",
        "salesNote",
        "dispatchNote",
        "procurementNote",
        "orderType",
        "orderDelivery",
      ],
      canViewDeliveryAddress: true,
    });
  });

  it("shows core, notes, and production columns for procurement and warehouse", () => {
    const procurement = subject("procurement", [P.ORDER.VIEW, P.PRODUCTION.VIEW, P.PRODUCTION.START_PULLING]);
    const result = resolveOrderListColumns(procurement);
    expect(result.allowedColumns).toEqual([
      "orderCode",
      "customer",
      "orderStatus",
      "slaDeadline",
      "cutOrderText",
      "requestedSlaText",
      "supplier",
      "salesNote",
      "dispatchNote",
      "procurementNote",
      "orderType",
    ]);
    expect(result.canViewDeliveryAddress).toBe(false);
  });

  it("returns empty list when user cannot view orders", () => {
    expect(resolveOrderListColumns(subject("none", []))).toEqual({
      allowedColumns: [],
      canViewDeliveryAddress: false,
    });
  });
});
