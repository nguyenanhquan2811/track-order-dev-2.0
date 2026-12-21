import { describe, expect, it } from "vitest";
import { PERMISSIONS, type PermissionCode } from "@/permissions/registry";

const productionExpected = {
  VIEW: "production:view",
  DASHBOARD_VIEW: "production:dashboard:view",
  MARK_NO_STOCK: "production:mark_no_stock",
  CREATE_CUT_ORDER: "production:create_cut_order",
  VIEW_SUPPLIERS: "production:view_suppliers",
  CREATE_SUPPLIER: "production:create_supplier",
  CONFIRM_SUPPLIER_ORDER: "production:confirm_supplier_order",
  START_PULLING: "production:start_pulling",
  UPLOAD_RECEIPT: "production:upload_receipt",
  CONFIRM_WAREHOUSE_RECEIPT: "production:confirm_warehouse_receipt",
  CONFIRM_STOCK_READY: "production:confirm_stock_ready",
  START_CUTTING: "production:start_cutting",
  FINISH_CUTTING: "production:finish_cutting",
} as const satisfies Record<string, PermissionCode>;

function flatten(value: unknown): string[] {
  return typeof value === "string"
    ? [value]
    : Object.values(value as Record<string, unknown>).flatMap(flatten);
}

describe("production permission registry", () => {
  it("exports each required key with its exact code", () => {
    expect(Object.keys(PERMISSIONS.PRODUCTION).sort()).toEqual(Object.keys(productionExpected).sort());
    expect(PERMISSIONS.PRODUCTION.VIEW).toBe("production:view");
    expect(PERMISSIONS.PRODUCTION.DASHBOARD_VIEW).toBe("production:dashboard:view");
    expect(PERMISSIONS.PRODUCTION.MARK_NO_STOCK).toBe("production:mark_no_stock");
    expect(PERMISSIONS.PRODUCTION.CREATE_CUT_ORDER).toBe("production:create_cut_order");
    expect(PERMISSIONS.PRODUCTION.VIEW_SUPPLIERS).toBe("production:view_suppliers");
    expect(PERMISSIONS.PRODUCTION.CREATE_SUPPLIER).toBe("production:create_supplier");
    expect(PERMISSIONS.PRODUCTION.CONFIRM_SUPPLIER_ORDER).toBe("production:confirm_supplier_order");
    expect(PERMISSIONS.PRODUCTION.START_PULLING).toBe("production:start_pulling");
    expect(PERMISSIONS.PRODUCTION.UPLOAD_RECEIPT).toBe("production:upload_receipt");
    expect(PERMISSIONS.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT).toBe("production:confirm_warehouse_receipt");
    expect(PERMISSIONS.PRODUCTION.CONFIRM_STOCK_READY).toBe("production:confirm_stock_ready");
    expect(PERMISSIONS.PRODUCTION.START_CUTTING).toBe("production:start_cutting");
    expect(PERMISSIONS.PRODUCTION.FINISH_CUTTING).toBe("production:finish_cutting");
  });

  it("has no duplicate code anywhere in the full catalog", () => {
    const codes = flatten(PERMISSIONS);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("keeps each production code compatible with the literal union", () => {
    const codes: PermissionCode[] = Object.values(PERMISSIONS.PRODUCTION);
    expect(codes).toEqual(Object.values(productionExpected));
  });
});
