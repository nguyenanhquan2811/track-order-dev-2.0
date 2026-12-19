import { describe, expect, it } from "vitest";
import type { Actor } from "@/modules/authz/domain/actor";
import { hasPermission, isAuthenticated } from "@/modules/authz/domain/actor";
import {
  authorizeOrderCommand,
  authorizeOrderDeliveryInfoPatch,
  authorizeOrderStatusTransition,
} from "@/modules/authz/policies/orderCommands";
import { buildOrderVisibilityWhere, canActorAccessOrder } from "@/modules/authz/policies/orderVisibility";
import { PERMISSIONS } from "@/permissions/registry";

function actor(overrides: Partial<Actor> = {}): Actor {
  return {
    id: 1,
    name: "Test",
    phone: "0123",
    roleId: 1,
    roleSlug: "admin",
    permissions: [],
    isActive: true,
    ...overrides,
  };
}

const admin = actor({
  permissions: [
    PERMISSIONS.ORDER.VIEW_ENTIRE, "order:create", PERMISSIONS.ORDER.UPDATE_BASIC, "order:update:status",
    "payment:update", "payment:approve", "order:update:delivery", "order:update:infor", "order:delete",
  ],
});
const sales = actor({ id: 2, roleSlug: "sales", permissions: ["order:create", "order:view"] });
const driver = actor({
  id: 3,
  roleSlug: "delivery",
  permissions: ["order:update:delivery", "order:update:status", "order:view"],
});
const accountant = actor({
  id: 5,
  roleSlug: "accountant",
  permissions: [PERMISSIONS.ORDER.VIEW_ENTIRE, "payment:approve"],
});

const ownOrder = { createdById: 2, deliveryPersonId: null, orderStatus: "CREATED", paymentStatus: "NOT_CONFIRMED" };
const unassignedOrder = { createdById: 99, deliveryPersonId: null, orderStatus: "PREPARED", paymentStatus: "AWAIT_APPROVAL" };
const assignedOrder = { ...unassignedOrder, deliveryPersonId: 3 };
const otherDriverOrder = { ...unassignedOrder, deliveryPersonId: 88 };

describe("actor helpers", () => {
  it("rejects anonymous and inactive actors", () => {
    expect(isAuthenticated(actor({ id: 0, isActive: false }))).toBe(false);
    expect(hasPermission(actor({ isActive: false, permissions: ["order:create"] }), "order:create")).toBe(false);
  });

  it("accepts a permission only for an active actor", () => {
    expect(hasPermission(admin, "order:create")).toBe(true);
  });
});

describe("order visibility policy", () => {
  it("gives VIEW_ENTIRE actors an unrestricted clause", () => {
    expect(buildOrderVisibilityWhere(admin)).toEqual({});
  });

  it("unions every compatible list grant for sales", () => {
    expect(buildOrderVisibilityWhere(sales)).toEqual({ OR: [{ createdById: sales.id }, { deliveryPersonId: sales.id }] });
    expect(canActorAccessOrder(sales, ownOrder)).toBe(true);
    expect(canActorAccessOrder(sales, unassignedOrder)).toBe(false);
  });

  it("lets delivery actors see assigned and claimable unassigned orders", () => {
    expect(buildOrderVisibilityWhere(driver)).toEqual({
      OR: [{ createdById: driver.id }, { deliveryPersonId: driver.id }, { deliveryPersonId: null }],
    });
    expect(canActorAccessOrder(driver, assignedOrder)).toBe(true);
    expect(canActorAccessOrder(driver, unassignedOrder)).toBe(true);
    expect(canActorAccessOrder(driver, otherDriverOrder)).toBe(false);
  });

  it("does not grant unassigned visibility merely from a similarly named permission", () => {
    const fallback = actor({ id: 7, roleSlug: "viewer", permissions: ["order:update:delivery"] });
    expect(canActorAccessOrder(fallback, unassignedOrder)).toBe(false);
  });
});

describe("order command authorization", () => {
  it("allows an admin command in any row scope", () => {
    expect(authorizeOrderStatusTransition(admin, otherDriverOrder, "PREPARED").allowed).toBe(true);
    expect(authorizeOrderCommand(admin, PERMISSIONS.ORDER.DELETE, otherDriverOrder).allowed).toBe(true);
  });

  it("denies a command before row policy when permission is missing", () => {
    const result = authorizeOrderStatusTransition(sales, ownOrder, "PREPARED");
    expect(result).toEqual({
      allowed: false,
      reason: "Bạn không có quyền cập nhật trạng thái đơn hàng.",
    });
  });

  it("allows cancelling with the dedicated grant and no status-update or delete permission", () => {
    const coordinator = actor({
      id: 4,
      roleSlug: "coordinator",
      permissions: [
        PERMISSIONS.ORDER.VIEW_ENTIRE,
        PERMISSIONS.ORDER.CANCEL,
        "order:update:infor",
        "order:update:delivery",
      ],
    });

    expect(authorizeOrderStatusTransition(coordinator, ownOrder, "CANCELLED"))
      .toEqual({ allowed: true });
  });

  it("returns a friendly cancellation error without exposing permission codes", () => {
    expect(authorizeOrderStatusTransition(sales, ownOrder, "CANCELLED")).toEqual({
      allowed: false,
      reason: "Bạn không có quyền hủy đơn hàng này.",
    });
  });

  it("allows a driver to claim an unassigned order", () => {
    expect(authorizeOrderCommand(driver, PERMISSIONS.ORDER.UPDATE_DELIVERY, unassignedOrder).allowed).toBe(true);
  });

  it("denies a driver access to another driver's order", () => {
    expect(authorizeOrderCommand(driver, PERMISSIONS.ORDER.UPDATE_DELIVERY, otherDriverOrder)).toEqual({
      allowed: false,
      reason: "Bạn không có quyền truy cập đơn hàng này.",
    });
  });

  it("lets a delivery actor update vehicle information on an assigned order", () => {
    expect(authorizeOrderDeliveryInfoPatch(driver, assignedOrder, { vehicleInfo: "51A-12345" }))
      .toEqual({ allowed: true });
  });

  it("keeps address and dispatch note coordinator-owned", () => {
    expect(authorizeOrderDeliveryInfoPatch(driver, assignedOrder, { deliveryAddress: "Địa chỉ mới" }))
      .toMatchObject({ allowed: false });
    expect(authorizeOrderDeliveryInfoPatch(driver, assignedOrder, { dispatchNote: "Ghi chú mới" }))
      .toMatchObject({ allowed: false });
  });

  it("rejects a mixed patch atomically when it includes a coordinator field", () => {
    expect(authorizeOrderDeliveryInfoPatch(driver, assignedOrder, {
      vehicleInfo: "51A-12345",
      deliveryAddress: "Không được sửa",
    })).toMatchObject({ allowed: false });
  });

  it("does not let a delivery actor update another driver's vehicle", () => {
    expect(authorizeOrderDeliveryInfoPatch(driver, otherDriverOrder, { vehicleInfo: "51A-12345" }))
      .toEqual({ allowed: false, reason: "Bạn không có quyền truy cập đơn hàng này." });
  });

  it("separates payment update from payment approval", () => {
    expect(authorizeOrderCommand(accountant, PERMISSIONS.PAYMENT.UPDATE, unassignedOrder).allowed).toBe(false);
    expect(authorizeOrderCommand(accountant, PERMISSIONS.PAYMENT.APPROVE, unassignedOrder).allowed).toBe(true);
  });

  it("enforces the dedicated basic-update permission", () => {
    expect(authorizeOrderCommand(sales, PERMISSIONS.ORDER.UPDATE_BASIC, ownOrder).reason)
      .toBe("Bạn không có quyền thực hiện thao tác này.");
  });
});
