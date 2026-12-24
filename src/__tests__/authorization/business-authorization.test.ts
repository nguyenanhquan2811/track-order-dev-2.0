import { describe, expect, it } from "vitest";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A } from "@/lib/authorization/business-actions";
import { compileOrderScopeWhere } from "@/lib/authorization/scopes/order-scope.server";
import type { AuthorizationSubject } from "@/lib/authorization/subject";
import { PERMISSIONS as P } from "@/permissions/registry";
import { BUSINESS_POLICY_REGISTRY } from "@/lib/authorization/business-policy-registry.server";
import { resolveCapabilitiesBatch } from "@/lib/authorization/resolve-capabilities.server";

const subject = (permissions: string[], extra: Partial<AuthorizationSubject> = {}): AuthorizationSubject => ({ id: 7, isActive: true, roleSlug: "custom", permissions, ...extra });
const unassigned = { createdById: 99, deliveryPersonId: null };
const assigned = { createdById: 99, deliveryPersonId: 7 };

describe("business authorization kernel", () => {
  it("maps every catalog action exactly once", () => {
    const flatten = (value: unknown): string[] => typeof value === "string" ? [value] : Object.values(value as Record<string, unknown>).flatMap(flatten);
    expect(Object.keys(BUSINESS_POLICY_REGISTRY).sort()).toEqual(flatten(A).sort());
  });
  it("fails closed for anonymous, inactive, unknown permissions and missing action permission", () => {
    expect(authorizeBusinessAction(null, A.DASHBOARD.PAGE_VIEW, undefined).reasonCode).toBe("UNAUTHENTICATED");
    expect(authorizeBusinessAction(subject([P.ORDER.VIEW], { isActive: false }), A.DASHBOARD.PAGE_VIEW, undefined).reasonCode).toBe("INACTIVE");
    expect(authorizeBusinessAction(subject(["unknown:permission"]), A.DASHBOARD.PAGE_VIEW, undefined).allowed).toBe(false);
  });

  it("composes list scope independently of permission order", () => {
    const left = authorizeBusinessAction(subject([P.ORDER.CREATE, P.ORDER.UPDATE_DELIVERY]), A.ORDER.LIST_VIEW, undefined);
    const right = authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY, P.ORDER.CREATE]), A.ORDER.LIST_VIEW, undefined);
    expect(left.allowed).toBe(true);
    expect(left.scope).toEqual(right.scope);
    expect(compileOrderScopeWhere(subject([]), left.scope)).toEqual({ OR: [{ createdById: 7 }, { deliveryPersonId: 7 }, { deliveryPersonId: null }] });
  });

  it("never narrows list scope when a compatible permission is added", () => {
    const base = authorizeBusinessAction(subject([P.ORDER.VIEW]), A.ORDER.LIST_VIEW, undefined);
    const extended = authorizeBusinessAction(subject([P.ORDER.VIEW, P.ORDER.UPDATE_DELIVERY]), A.ORDER.LIST_VIEW, undefined);
    expect(base.scope).toMatchObject({ kind: "order", grants: ["CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR"] });
    expect(extended.scope).toMatchObject({ kind: "order", grants: ["CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR", "UNASSIGNED"] });
  });

  it("never narrows record scope when a compatible permission is added", () => {
    const creator = { createdById: 7, deliveryPersonId: null };
    const base = authorizeBusinessAction(subject([P.ORDER.VIEW_DETAIL]), A.ORDER.DETAIL_VIEW, creator);
    const extended = authorizeBusinessAction(subject([P.ORDER.VIEW_DETAIL, P.ORDER.UPDATE_DELIVERY]), A.ORDER.DETAIL_VIEW, creator);
    expect(base.allowed).toBe(true);
    expect(extended.allowed).toBe(true);
    expect(extended.scope).toMatchObject({ kind: "order", grants: ["CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR"] });

    const paymentBase = authorizeBusinessAction(subject([P.PAYMENT.APPROVE]), A.PAYMENT.APPROVAL_DECIDE, creator);
    const paymentExtended = authorizeBusinessAction(subject([P.PAYMENT.APPROVE, P.ORDER.UPDATE_DELIVERY]), A.PAYMENT.APPROVAL_DECIDE, creator);
    expect(paymentBase.allowed).toBe(true);
    expect(paymentExtended.allowed).toBe(true);
  });

  it("requires the assigned driver for delivering and delivered transitions even with global scope", () => {
    const coordinator = subject([P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_DELIVERY, P.ORDER.VIEW_ENTIRE]);
    expect(authorizeBusinessAction(coordinator, A.ORDER.STATUS_TRANSITION, { ...unassigned, orderStatus: "PREPARED", paymentStatus: "NOT_CONFIRMED", toStatus: "DELIVERING" }).allowed).toBe(false);
  });

  it("keeps the legacy delivery companion permission for transitions out of delivery stages", () => {
    const informationEditor = subject([P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_INFOR, P.ORDER.VIEW_ENTIRE]);
    const deliveryEditor = subject([P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_DELIVERY, P.ORDER.VIEW_ENTIRE]);
    const prepared = { ...assigned, orderStatus: "PREPARED", paymentStatus: "NOT_CONFIRMED", toStatus: "NO_STOCK" };
    const delivering = { ...assigned, orderStatus: "DELIVERING", paymentStatus: "NOT_CONFIRMED", toStatus: "PREPARED" };
    expect(authorizeBusinessAction(informationEditor, A.ORDER.STATUS_TRANSITION, prepared).allowed).toBe(false);
    expect(authorizeBusinessAction(informationEditor, A.ORDER.STATUS_TRANSITION, delivering).allowed).toBe(false);
    expect(authorizeBusinessAction(deliveryEditor, A.ORDER.STATUS_TRANSITION, prepared).allowed).toBe(true);
    expect(authorizeBusinessAction(deliveryEditor, A.ORDER.STATUS_TRANSITION, delivering).allowed).toBe(true);
  });

  it("lets delivery permission enter the queue but does not leak unassigned scope to detail", () => {
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY]), A.ORDER.LIST_VIEW, undefined).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY, P.ORDER.VIEW_DETAIL]), A.ORDER.DETAIL_VIEW, unassigned).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY, P.ORDER.VIEW_DETAIL]), A.ORDER.DETAIL_VIEW, assigned).allowed).toBe(true);
  });

  it("does not leak the delivery queue's unassigned grant into other record actions", () => {
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY, P.PAYMENT.APPROVE]), A.PAYMENT.APPROVAL_DECIDE, unassigned).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY, P.ORDER.DELETE]), A.ORDER.DELETE, unassigned).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY, P.ORDER.VIEW_DETAIL_PUBLIC]), A.TRACKING.LINK_CREATE, unassigned).allowed).toBe(false);
  });

  it("does not let global scope replace an action permission", () => {
    expect(authorizeBusinessAction(subject([P.ORDER.VIEW_ENTIRE]), A.ORDER.DELIVERY_CLAIM, unassigned).reasonCode).toBe("MISSING_PERMISSION");
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY]), A.ORDER.DELIVERY_CLAIM, unassigned).allowed).toBe(true);
  });

  it("requires a dedicated cancel grant and preserves the row scope and driver transitions", () => {
    const driver = subject([P.ORDER.UPDATE_STATUS, P.ORDER.UPDATE_DELIVERY], { roleSlug: "delivery" });
    const cancel = { ...assigned, orderStatus: "DELIVERING", toStatus: "CANCELLED" };
    expect(authorizeBusinessAction(driver, A.ORDER.STATUS_TRANSITION, cancel).allowed).toBe(false);
    expect(authorizeBusinessAction(driver, A.ORDER.STATUS_TRANSITION, { ...cancel, toStatus: "DELIVERED" }).allowed).toBe(true);
    expect(authorizeBusinessAction(driver, A.ORDER.DELIVERY_UNCLAIM, assigned).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.ORDER.CANCEL]), A.ORDER.STATUS_TRANSITION, cancel).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.ORDER.CANCEL]), A.ORDER.STATUS_TRANSITION, { ...cancel, ...unassigned }).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ORDER.CANCEL, P.ORDER.VIEW_ENTIRE]), A.ORDER.STATUS_TRANSITION, { ...cancel, ...unassigned }).allowed).toBe(true);
  });

  it("lets global viewers read without reopening and preserves the creator path", () => {
    const reopen = { ...unassigned, orderStatus: "CANCELLED", toStatus: "CREATED" };
    const viewer = subject([P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW_DETAIL], { roleSlug: "accountant" });
    expect(authorizeBusinessAction(viewer, A.ORDER.DETAIL_VIEW, reopen).allowed).toBe(true);
    expect(authorizeBusinessAction(viewer, A.ORDER.STATUS_REOPEN, reopen).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_INFOR]), A.ORDER.STATUS_REOPEN, reopen).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ORDER.REOPEN, P.ORDER.VIEW_ENTIRE]), A.ORDER.STATUS_REOPEN, reopen).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.ORDER.REOPEN]), A.ORDER.STATUS_REOPEN, reopen).allowed).toBe(false);
    const sales = subject([P.ORDER.CREATE], { roleSlug: "sales" });
    expect(authorizeBusinessAction(sales, A.ORDER.STATUS_REOPEN, { ...reopen, createdById: sales.id }).allowed).toBe(true);
    expect(authorizeBusinessAction(sales, A.ORDER.STATUS_REOPEN, reopen).allowed).toBe(false);
  });

  it("authorizes user and role list views without target context", () => {
    expect(authorizeBusinessAction(subject([P.USER.VIEW_LIST]), A.USER.LIST_VIEW, undefined).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([]), A.USER.LIST_VIEW, undefined).reasonCode).toBe("MISSING_PERMISSION");
    expect(authorizeBusinessAction(subject([P.ROLE.VIEW_LIST]), A.ROLE.LIST_VIEW, undefined).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([]), A.ROLE.LIST_VIEW, undefined).reasonCode).toBe("MISSING_PERMISSION");
  });

  it("keeps target-free create actions outside target invariants", () => {
    expect(authorizeBusinessAction(subject([P.USER.UPDATE]), A.USER.CREATE, undefined).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.ROLE.CREATE]), A.ROLE.CREATE, undefined).allowed).toBe(true);
  });

  it("separates payment update and approval", () => {
    const creator = { createdById: 7, deliveryPersonId: null };
    const assignee = { createdById: 99, deliveryPersonId: 7 };
    expect(authorizeBusinessAction(subject([P.PAYMENT.UPDATE]), A.PAYMENT.STATUS_UPDATE, creator).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.PAYMENT.UPDATE]), A.PAYMENT.APPROVAL_DECIDE, creator).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.PAYMENT.APPROVE]), A.PAYMENT.APPROVAL_DECIDE, creator).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.PAYMENT.APPROVE]), A.PAYMENT.APPROVAL_DECIDE, assignee).allowed).toBe(true);
  });

  it("protects target user and immutable admin role invariants", () => {
    expect(authorizeBusinessAction(subject([P.USER.UPDATE]), A.USER.ROLE_ASSIGN, {
      targetUserId: 7, targetRoleSlug: null, targetIsActive: true, nextRoleSlug: null, activeAdminCount: 1,
    }).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ROLE.UPDATE]), A.ROLE.UPDATE, { targetRoleSlug: "admin", isActorsRole: false }).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ROLE.DELETE]), A.ROLE.USERS_UNASSIGN_ALL, {
      targetRoleSlug: "admin", isActorsRole: false, assignedActiveUserCount: 0,
    }).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ROLE.DELETE]), A.ROLE.DELETE, {
      targetRoleSlug: "admin", isActorsRole: false, assignedUserCount: 0,
    }).allowed).toBe(false);
  });

  it("fails closed when a target invariant policy receives no target", () => {
    expect(authorizeBusinessAction(subject([P.USER.UPDATE]), A.USER.PROFILE_EDIT, undefined as never).reasonCode).toBe("INCOMPLETE_CONTEXT");
    expect(authorizeBusinessAction(subject([P.ROLE.UPDATE]), A.ROLE.UPDATE, undefined as never).reasonCode).toBe("INCOMPLETE_CONTEXT");
  });

  it("keeps password reset separate from profile and role updates", () => {
    const target = { targetUserId: 9 };
    expect(authorizeBusinessAction(subject([P.USER.UPDATE]), A.USER.PROFILE_EDIT, target).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.USER.UPDATE]), A.USER.PASSWORD_RESET, target).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.USER.RESET_PASSWORD]), A.USER.PASSWORD_RESET, target).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.USER.RESET_PASSWORD]), A.USER.PROFILE_EDIT, target).allowed).toBe(false);
  });

  it("protects only the last active admin", () => {
    const administrator = subject([P.USER.UPDATE, P.USER.DELETE], { id: 1, roleSlug: "admin" });
    const activeLastAdmin = { targetUserId: 2, targetRoleSlug: "admin", targetIsActive: true, activeAdminCount: 1 };
    const inactiveAdmin = { targetUserId: 2, targetRoleSlug: "admin", targetIsActive: false, activeAdminCount: 1 };
    expect(authorizeBusinessAction(administrator, A.USER.DELETE, activeLastAdmin).allowed).toBe(false);
    expect(authorizeBusinessAction(administrator, A.USER.ROLE_ASSIGN, { ...activeLastAdmin, nextRoleSlug: "staff" }).allowed).toBe(false);
    expect(authorizeBusinessAction(administrator, A.USER.DELETE, inactiveAdmin).allowed).toBe(true);
    expect(authorizeBusinessAction(administrator, A.USER.ROLE_ASSIGN, { ...inactiveAdmin, nextRoleSlug: "staff" }).allowed).toBe(true);
  });

  it("evaluates photo deletion per item and preserves evidence invariants", () => {
    const uploader = subject([]);
    const base = {
      createdById: 7,
      deliveryPersonId: null,
      orderStatus: "CREATED",
      paymentStatus: "NOT_CONFIRMED",
      uploadedById: 7,
      photoKind: "BEFORE_DELIVERY",
      paymentEvidenceCount: 0,
    };
    expect(authorizeBusinessAction(uploader, A.ORDER.PHOTO_DELETE, base).allowed).toBe(true);
    expect(authorizeBusinessAction(uploader, A.ORDER.PHOTO_DELETE, { ...base, uploadedById: 99 }).allowed).toBe(false);
    // uploader (no UPDATE_INFOR) vẫn bị chặn khi đơn DELIVERED
    expect(authorizeBusinessAction(uploader, A.ORDER.PHOTO_DELETE, { ...base, orderStatus: "DELIVERED" }).allowed).toBe(false);
    // user có UPDATE_INFOR được phép xóa ảnh giao hàng kể cả khi DELIVERED
    const manager = subject([P.ORDER.UPDATE_INFOR]);
    expect(authorizeBusinessAction(manager, A.ORDER.PHOTO_DELETE, { ...base, orderStatus: "DELIVERED" }).allowed).toBe(true);
    expect(authorizeBusinessAction(uploader, A.ORDER.PHOTO_DELETE, {
      ...base,
      photoKind: "CONFIRM_RECEIPT_PAYMENT",
      paymentStatus: "AWAIT_APPROVAL",
      paymentEvidenceCount: 1,
    }).allowed).toBe(false);

    const capabilities = resolveCapabilitiesBatch(uploader, A.ORDER.PHOTO_DELETE, Array.from({ length: 100 }, (_, index) => ({
      id: index + 1,
      context: { ...base, uploadedById: index % 2 === 0 ? 7 : 99 },
    })));
    expect(capabilities.size).toBe(100);
    expect(capabilities.get(1)).toBe(true);
    expect(capabilities.get(2)).toBe(false);
  });

  it("fails closed when invariant fields are omitted at runtime", () => {
    const manager = subject([P.USER.DELETE]);
    expect(authorizeBusinessAction(manager, A.USER.DELETE, {
      targetUserId: 9,
      targetRoleSlug: "admin",
      targetIsActive: true,
    } as never).reasonCode).toBe("INCOMPLETE_CONTEXT");
    expect(authorizeBusinessAction(subject([]), A.ORDER.PHOTO_DELETE, {
      createdById: 7,
      deliveryPersonId: null,
      uploadedById: 7,
    } as never).reasonCode).toBe("INCOMPLETE_CONTEXT");
  });

  it("allows every order list viewer to see sales, dispatch, and procurement notes", () => {
    for (const action of [
      A.ORDER.FIELD_SALES_NOTE_VIEW,
      A.ORDER.FIELD_DISPATCH_NOTE_VIEW,
      A.ORDER.FIELD_PROCUREMENT_NOTE_VIEW,
    ]) {
      expect(authorizeBusinessAction(subject([P.ORDER.VIEW]), action, undefined).allowed).toBe(true);
      expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY]), action, undefined).allowed).toBe(true);
      expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_INFOR]), action, undefined).allowed).toBe(true);
      expect(authorizeBusinessAction(subject([P.ORDER.VIEW_ENTIRE]), action, undefined).allowed).toBe(true);
      expect(authorizeBusinessAction(subject([]), action, undefined).reasonCode).toBe("MISSING_PERMISSION");
    }
  });

  it("authorizes production list fields for production:view, view:entire, and order:create for cut order columns", () => {
    expect(authorizeBusinessAction(subject([P.PRODUCTION.VIEW]), A.ORDER.FIELD_SUPPLIER_VIEW, undefined).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.ORDER.VIEW_ENTIRE]), A.ORDER.FIELD_SUPPLIER_VIEW, undefined).allowed).toBe(true);
    expect(authorizeBusinessAction(subject([P.ORDER.CREATE]), A.ORDER.FIELD_SUPPLIER_VIEW, undefined).allowed).toBe(false);
    expect(authorizeBusinessAction(subject([P.ORDER.VIEW]), A.ORDER.FIELD_SUPPLIER_VIEW, undefined).allowed).toBe(false);

    for (const action of [A.ORDER.FIELD_CUT_ORDER_TEXT_VIEW, A.ORDER.FIELD_REQUESTED_SLA_TEXT_VIEW]) {
      expect(authorizeBusinessAction(subject([P.PRODUCTION.VIEW]), action, undefined).allowed).toBe(true);
      expect(authorizeBusinessAction(subject([P.ORDER.CREATE]), action, undefined).allowed).toBe(true);
      expect(authorizeBusinessAction(subject([P.ORDER.VIEW_ENTIRE]), action, undefined).allowed).toBe(true);
      expect(authorizeBusinessAction(subject([P.ORDER.VIEW]), action, undefined).allowed).toBe(false);
      expect(authorizeBusinessAction(subject([P.ORDER.UPDATE_DELIVERY]), action, undefined).allowed).toBe(false);
    }
  });
});

