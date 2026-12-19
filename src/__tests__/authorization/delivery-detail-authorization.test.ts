import { describe, expect, it } from "vitest";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A } from "@/lib/authorization/business-actions";
import { compileOrderScopeWhere, resolveOrderScope } from "@/lib/authorization/scopes/order-scope.server";
import { PERMISSIONS as P } from "@/permissions/registry";
import type { AuthorizationSubject } from "@/lib/authorization/subject";

const actor = (permissions: AuthorizationSubject["permissions"], id = 7): AuthorizationSubject => ({ id, roleSlug: "delivery", isActive: true, permissions });
const record = { createdById: 2, deliveryPersonId: null, orderStatus: "PREPARED" as const };

describe("delivery detail read grant", () => {
  it("requires both VIEW and UPDATE_DELIVERY, and scopes to self-assigned or unassigned only", () => {
    const driver = actor([P.ORDER.VIEW, P.ORDER.UPDATE_DELIVERY]);
    expect(authorizeBusinessAction(driver, A.ORDER.DELIVERY_DETAIL_VIEW, { ...record, deliveryPersonId: 7 }).allowed).toBe(true);
    expect(authorizeBusinessAction(driver, A.ORDER.DELIVERY_DETAIL_VIEW, record).allowed).toBe(true);
    expect(authorizeBusinessAction(driver, A.ORDER.DELIVERY_DETAIL_VIEW, { ...record, deliveryPersonId: 8 }).allowed).toBe(false);
    expect(authorizeBusinessAction(actor([P.ORDER.VIEW]), A.ORDER.DELIVERY_DETAIL_VIEW, record).allowed).toBe(false);
    expect(authorizeBusinessAction(actor([P.ORDER.UPDATE_DELIVERY]), A.ORDER.DELIVERY_DETAIL_VIEW, record).allowed).toBe(false);
    expect(authorizeBusinessAction(driver, A.ORDER.DETAIL_VIEW, record).allowed).toBe(false);
    expect(authorizeBusinessAction(driver, A.ORDER.DELIVERY_ADDRESS_UPDATE, record).allowed).toBe(false);
    expect(authorizeBusinessAction(driver, A.ORDER.STATUS_TRANSITION, { ...record, toStatus: "DELIVERING" }).allowed).toBe(false);
    expect(authorizeBusinessAction(driver, A.ORDER.DELIVERY_PHOTO_UPLOAD, record).allowed).toBe(false);
  });

  it("does not widen visibility helpers or payment/production capabilities", () => {
    const driver = actor([P.ORDER.VIEW, P.ORDER.UPDATE_DELIVERY]);
    const scope = resolveOrderScope(driver, ["CREATED_BY_ACTOR", "ASSIGNED_TO_ACTOR"], A.ORDER.DETAIL_VIEW);
    expect(compileOrderScopeWhere(driver, scope)).toEqual({ OR: [{ createdById: 7 }, { deliveryPersonId: 7 }] });
    expect(authorizeBusinessAction(driver, A.PAYMENT.OPERATIONS_VIEW, record).allowed).toBe(false);
    expect(authorizeBusinessAction(driver, A.PRODUCTION.VIEW_DETAIL, { kind: "record", record: { orderId: 1, ...record, activeCase: null } }).allowed).toBe(false);
  });
});
