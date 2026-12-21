import { describe, expect, it } from "vitest";
import { BUSINESS_ACTIONS as A, type ProductionActionContext, type ProductionOrderStatus, type ProductionRecordContext, type ProductionStage } from "@/lib/authorization/business-actions";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { compileProductionScopeWhere, isValidProductionRecord, resolveProductionScope } from "@/lib/authorization/scopes/production-scope.server";
import { PERMISSIONS } from "@/permissions/registry";
import type { AuthorizationSubject } from "@/lib/authorization/subject";

const caseId = "ckfritrvg0000kdtwc766fful";
const record: ProductionRecordContext = {
  orderId: 12,
  createdById: 3,
  deliveryPersonId: 8,
  orderStatus: "PULLING",
  activeCase: { id: caseId, orderId: 12, cycle: 1, stage: "PULLING", closedAt: null },
};
const actor = (overrides: Partial<AuthorizationSubject> = {}): AuthorizationSubject => ({
  id: 3,
  isActive: true,
  roleSlug: "sales",
  permissions: [PERMISSIONS.PRODUCTION.VIEW],
  ...overrides,
});
const context = { kind: "record" as const, record };
const defaultStatusForStage: Record<ProductionStage, ProductionOrderStatus> = {
  AWAITING_CUT_ORDER: "NO_STOCK",
  CUT_ORDER_CREATED: "CUT_ORDER_CREATED",
  SUPPLIER_ORDERED: "SUPPLIER_ORDERED",
  PULLING: "PULLING",
  WAREHOUSE_RECEIVED: "WAREHOUSE_RECEIVED",
  STOCK_READY: "STOCK_READY",
};
const atStage = (stage: ProductionStage, orderStatus: ProductionOrderStatus = defaultStatusForStage[stage]) => ({
  kind: "record" as const,
  record: { ...record, orderStatus, activeCase: { ...record.activeCase!, stage } },
});

describe("production authorization", () => {
  it("requires active actor and exact production permission, not order permission", () => {
    expect(authorizeBusinessAction(null, A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
    expect(authorizeBusinessAction(actor({ isActive: false }), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
    expect(authorizeBusinessAction(actor({ permissions: [PERMISSIONS.ORDER.VIEW_ENTIRE] }), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
  });

  it("allows view by permission and constrains sales to own records", () => {
    expect(authorizeBusinessAction(actor(), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(true);
    expect(authorizeBusinessAction(actor({ id: 4 }), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
  });

  it("requires owner for cut order even for admin and rejects wrong stage writes", () => {
    const admin = actor({ id: 5, roleSlug: "admin", permissions: [PERMISSIONS.PRODUCTION.CREATE_CUT_ORDER] });
    expect(authorizeBusinessAction(admin, A.PRODUCTION.CREATE_CUT_ORDER, context).allowed).toBe(false);
    expect(authorizeBusinessAction(admin, A.PRODUCTION.CREATE_CUT_ORDER, atStage("AWAITING_CUT_ORDER")).allowed).toBe(false);
    const owned = { kind: "record" as const, record: { ...record, orderStatus: "NO_STOCK" as const, createdById: 3, activeCase: null } };
    const ownerAdmin = { ...admin, id: 3 };
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.CREATE_CUT_ORDER, owned).allowed).toBe(true);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.CREATE_CUT_ORDER, atStage("AWAITING_CUT_ORDER")).allowed).toBe(true);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.CREATE_CUT_ORDER, atStage("CUT_ORDER_CREATED")).allowed).toBe(false);
    expect(authorizeBusinessAction(actor({ roleSlug: "warehouse", permissions: [PERMISSIONS.PRODUCTION.START_PULLING] }), A.PRODUCTION.START_PULLING, context).allowed).toBe(false);
  });

  it("enforces active-case stage cutoffs for procurement and warehouse", () => {
    const procurement = actor({ id: 14, roleSlug: "procurement", permissions: [PERMISSIONS.PRODUCTION.CONFIRM_SUPPLIER_ORDER, PERMISSIONS.PRODUCTION.START_PULLING] });
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.CONFIRM_SUPPLIER_ORDER, atStage("CUT_ORDER_CREATED")).allowed).toBe(true);
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.CONFIRM_SUPPLIER_ORDER, context).allowed).toBe(false);
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.START_PULLING, atStage("SUPPLIER_ORDERED")).allowed).toBe(true);
    const warehouse = actor({ id: 15, roleSlug: "warehouse", permissions: [PERMISSIONS.PRODUCTION.UPLOAD_RECEIPT, PERMISSIONS.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT] });
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.UPLOAD_RECEIPT, context).allowed).toBe(true);
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, context).allowed).toBe(true);
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.UPLOAD_RECEIPT, atStage("SUPPLIER_ORDERED")).allowed).toBe(false);
  });

  it("lets a coordinator flag no-stock and confirm stock-ready only within order scope and at the right stage", () => {
    const coordinator = actor({
      id: 20,
      roleSlug: "coordinator",
      permissions: [
        PERMISSIONS.ORDER.VIEW_DETAIL,
        PERMISSIONS.ORDER.VIEW_ENTIRE,
        PERMISSIONS.PRODUCTION.MARK_NO_STOCK,
        PERMISSIONS.PRODUCTION.CONFIRM_STOCK_READY,
      ],
    });
    const scoped = {
      ...coordinator,
      permissions: [
        PERMISSIONS.ORDER.VIEW_DETAIL,
        PERMISSIONS.PRODUCTION.MARK_NO_STOCK,
        PERMISSIONS.PRODUCTION.CONFIRM_STOCK_READY,
      ],
    };
    const created: ProductionActionContext = { kind: "record", record: { ...record, orderStatus: "CREATED", activeCase: null } };
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.MARK_NO_STOCK, created).allowed).toBe(true);
    expect(authorizeBusinessAction(scoped, A.PRODUCTION.MARK_NO_STOCK, created).allowed).toBe(false);
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.CONFIRM_STOCK_READY, atStage("PULLING")).allowed).toBe(false);
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.CONFIRM_STOCK_READY, atStage("WAREHOUSE_RECEIVED")).allowed).toBe(true);
  });

  it("fails closed for incomplete, terminal, and mismatched case tuples", () => {
    expect(isValidProductionRecord({ ...record, activeCase: { ...record.activeCase!, orderId: 99 } })).toBe(false);
    expect(isValidProductionRecord({ ...record, activeCase: undefined } as never)).toBe(false);
    expect(isValidProductionRecord({ ...record, activeCase: { ...record.activeCase!, closedAt: new Date("2026-01-01T00:00:00Z") } } as never)).toBe(false);
    expect(isValidProductionRecord({ ...record, activeCase: { ...record.activeCase!, stage: undefined } } as never)).toBe(false);
    expect(authorizeBusinessAction(actor(), A.PRODUCTION.VIEW_DETAIL, { kind: "record", record: { ...record, orderStatus: "NO_STOCK", activeCase: null } }).allowed).toBe(true);
    expect(authorizeBusinessAction(actor(), A.PRODUCTION.VIEW_DETAIL, { kind: "record", record: { ...record, orderStatus: "DELIVERED" } }).allowed).toBe(false);
  });

  it("compiles a DB filter before pagination and does not widen custom-role scope", () => {
    const custom = actor({ id: 100, roleSlug: "custom", permissions: [PERMISSIONS.PRODUCTION.VIEW] });
    const queue = authorizeBusinessAction(custom, A.PRODUCTION.VIEW_QUEUE, { kind: "queue" });
    expect(queue.allowed).toBe(true);
    if (queue.scope.kind !== "production") throw new Error("Expected a production queue scope");
    expect(compileProductionScopeWhere(custom, queue.scope)).toMatchObject({ AND: [
      { id: { gt: 0 } }, { OR: expect.any(Array) }, { OR: [{ createdById: custom.id }] },
    ] });
    expect(authorizeBusinessAction(custom, A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
    expect(authorizeBusinessAction(custom, A.PRODUCTION.VIEW_DETAIL, { kind: "record", record: { ...record, createdById: custom.id } }).allowed).toBe(true);
  });

  it("uses the same active stage filter for a warehouse queue and detail", () => {
    const warehouse = actor({ id: 15, roleSlug: "warehouse" });
    const decision = authorizeBusinessAction(warehouse, A.PRODUCTION.VIEW_QUEUE, { kind: "queue" });
    expect(decision.allowed).toBe(true);
    expect(decision.scope.kind).toBe("production");
    if (decision.scope.kind === "production") {
      expect(compileProductionScopeWhere(warehouse, decision.scope)).toMatchObject({ AND: [
        { id: { gt: 0 }, createdById: { gt: 0 } },
        { productionCases: { some: {
          closedAt: null, cycle: { gt: 0 },
          stage: { in: ["PULLING", "WAREHOUSE_RECEIVED", "STOCK_READY"] },
        } } },
      ] });
    }
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.VIEW_DETAIL, atStage("SUPPLIER_ORDERED")).allowed).toBe(false);
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(true);
  });

  it("requires the distinct dashboard grant as well as production view and retains actor scope", () => {
    const dashboardPermission = PERMISSIONS.PRODUCTION.DASHBOARD_VIEW;
    const warehouse = actor({ id: 15, roleSlug: "warehouse", permissions: [
      PERMISSIONS.PRODUCTION.VIEW, dashboardPermission,
    ] });
    const dashboard = authorizeBusinessAction(warehouse, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" });
    expect(dashboard.allowed).toBe(true);
    expect(dashboard.scope).toMatchObject({ kind: "production", activeStages: ["PULLING", "WAREHOUSE_RECEIVED", "STOCK_READY"] });
    expect(authorizeBusinessAction({ ...warehouse, permissions: [dashboardPermission] }, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" }).allowed).toBe(false);
    expect(authorizeBusinessAction({ ...warehouse, permissions: [PERMISSIONS.PRODUCTION.VIEW] }, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" }).allowed).toBe(false);
    expect(authorizeBusinessAction({ ...warehouse, roleSlug: "custom", id: 101 }, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" }).scope)
      .toMatchObject({ kind: "production", grants: ["CREATED_BY_ACTOR"] });
    expect(authorizeBusinessAction({ ...warehouse, permissions: [PERMISSIONS.ORDER.VIEW_ENTIRE] }, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" }).allowed).toBe(false);
  });

  it("does not let a malformed active case use the legacy NO_STOCK path", () => {
    const sales = actor();
    const queue = resolveProductionScope(sales, { kind: "queue" }, A.PRODUCTION.VIEW_QUEUE);
    expect(compileProductionScopeWhere(sales, queue)).toMatchObject({ AND: [
      { id: { gt: 0 }, createdById: { gt: 0 } },
      { OR: [
        { productionCases: { some: { cycle: { gt: 0 }, closedAt: null } } },
        { orderStatus: "NO_STOCK", productionCases: { none: { closedAt: null } } },
      ] },
      { OR: [{ createdById: sales.id }] },
    ] });
    for (const malformed of [
      { cycle: 0 }, { id: "" }, { id: "  " }, { id: "case-2" }, { id: caseId.replace("f", "-") },
      { id: caseId.replace("f", "F") }, { id: caseId.replace("f", "é") }, { id: `${caseId}\n` },
      { id: `${caseId}abcdef` },
    ]) {
      const invalid = { ...record, activeCase: { ...record.activeCase!, ...malformed } };
      expect(authorizeBusinessAction(sales, A.PRODUCTION.VIEW_DETAIL, { kind: "record", record: invalid }).allowed).toBe(false);
      expect(authorizeBusinessAction(actor({ id: 15, roleSlug: "warehouse" }), A.PRODUCTION.VIEW_DETAIL, { kind: "record", record: invalid }).allowed).toBe(false);
    }
    expect(isValidProductionRecord({ ...record, activeCase: { ...record.activeCase!, id: `${caseId}abcde` } })).toBe(true);
    expect(authorizeBusinessAction(sales, A.PRODUCTION.VIEW_DETAIL, { kind: "record", record: { ...record, orderStatus: "NO_STOCK", activeCase: null } }).allowed).toBe(true);
  });

  it("keeps supplier catalog capability codes distinct", () => {
    expect(authorizeBusinessAction(actor({ permissions: [PERMISSIONS.PRODUCTION.VIEW] }), A.PRODUCTION.CREATE_SUPPLIER, { kind: "supplier_catalog" }).allowed).toBe(false);
    expect(authorizeBusinessAction(actor({ permissions: [PERMISSIONS.PRODUCTION.VIEW_SUPPLIERS] }), A.PRODUCTION.VIEW_SUPPLIERS, { kind: "supplier_catalog" }).allowed).toBe(true);
    expect(authorizeBusinessAction(actor(), A.PRODUCTION.VIEW_QUEUE, context).allowed).toBe(false);
  });

  const p = PERMISSIONS.PRODUCTION;
  const catalog = { kind: "supplier_catalog" } as const;
  const broadOrderPermissions = Object.values(PERMISSIONS.ORDER);
  const coordinator = actor({
    id: 20,
    roleSlug: "coordinator",
    permissions: [PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.ORDER.VIEW_ENTIRE],
  });
  const procurement = actor({ id: 14, roleSlug: "procurement" });
  const warehouse = actor({ id: 15, roleSlug: "warehouse" });
  const created: ProductionActionContext = { kind: "record", record: { ...record, orderStatus: "CREATED", activeCase: null } };
  const checks = [
    [A.PRODUCTION.VIEW_QUEUE, p.VIEW, p.UPLOAD_RECEIPT, actor(), { kind: "queue" }],
    [A.PRODUCTION.VIEW_DETAIL, p.VIEW, p.CREATE_CUT_ORDER, actor(), context],
    [A.PRODUCTION.MARK_NO_STOCK, p.MARK_NO_STOCK, p.CONFIRM_STOCK_READY, coordinator, created],
    [A.PRODUCTION.CREATE_CUT_ORDER, p.CREATE_CUT_ORDER, p.VIEW, actor(), atStage("AWAITING_CUT_ORDER")],
    [A.PRODUCTION.VIEW_SUPPLIERS, p.VIEW_SUPPLIERS, p.CREATE_SUPPLIER, procurement, catalog],
    [A.PRODUCTION.CREATE_SUPPLIER, p.CREATE_SUPPLIER, p.VIEW_SUPPLIERS, procurement, catalog],
    [A.PRODUCTION.CONFIRM_SUPPLIER_ORDER, p.CONFIRM_SUPPLIER_ORDER, p.START_PULLING, procurement, atStage("CUT_ORDER_CREATED")],
    [A.PRODUCTION.START_PULLING, p.START_PULLING, p.CONFIRM_SUPPLIER_ORDER, procurement, atStage("SUPPLIER_ORDERED")],
    [A.PRODUCTION.UPLOAD_RECEIPT, p.UPLOAD_RECEIPT, p.CONFIRM_WAREHOUSE_RECEIPT, warehouse, atStage("PULLING")],
    [A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, p.CONFIRM_WAREHOUSE_RECEIPT, p.UPLOAD_RECEIPT, warehouse, atStage("PULLING")],
    [A.PRODUCTION.CONFIRM_STOCK_READY, p.CONFIRM_STOCK_READY, p.MARK_NO_STOCK, coordinator, atStage("WAREHOUSE_RECEIVED")],
  ] as const;

  it.each(checks)("%s needs its own production grant", (action, expected, other, subject, input) => {
    expect(authorizeBusinessAction({ ...subject, permissions: [...broadOrderPermissions, expected] }, action, input).allowed).toBe(true);
    expect(authorizeBusinessAction({ ...subject, permissions: [...broadOrderPermissions, other] }, action, input).allowed).toBe(false);
    expect(authorizeBusinessAction({ ...subject, permissions: broadOrderPermissions }, action, input).allowed).toBe(false);
    expect(authorizeBusinessAction({ ...subject, permissions: [] }, action, input).allowed).toBe(false);
  });

  it("lets procurement read at the cut-order handoff, not before", () => {
    const reader = { ...procurement, permissions: [p.VIEW] };
    expect(authorizeBusinessAction(reader, A.PRODUCTION.VIEW_DETAIL, atStage("AWAITING_CUT_ORDER")).allowed).toBe(false);
    expect(authorizeBusinessAction(reader, A.PRODUCTION.VIEW_DETAIL, atStage("CUT_ORDER_CREATED")).allowed).toBe(true);
  });
});
