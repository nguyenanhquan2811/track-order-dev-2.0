import { describe, expect, it } from "vitest";
import {
  BUSINESS_ACTIONS as A,
  type ProductionActionContext,
  type ProductionOrderStatus,
  type ProductionRecordContext,
  type ProductionStage,
  type ProductionTrack,
} from "@/lib/authorization/business-actions";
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
  activeCase: { id: caseId, orderId: 12, cycle: 1, stage: "PULLING", nextTrack: "PULLING", closedAt: null },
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
  CUTTING: "CUTTING",
  PULLING: "PULLING",
  STOCK_READY: "STOCK_READY",
};
const atStage = (
  stage: ProductionStage,
  options: { orderStatus?: ProductionOrderStatus; nextTrack?: ProductionTrack | null } = {},
) => ({
  kind: "record" as const,
  record: {
    ...record,
    orderStatus: options.orderStatus ?? defaultStatusForStage[stage],
    activeCase: {
      ...record.activeCase!,
      stage,
      nextTrack: options.nextTrack === undefined
        ? (stage === "CUTTING" ? "CUTTING" : stage === "PULLING" ? "PULLING" : null)
        : options.nextTrack,
    },
  },
});

describe("production authorization V2", () => {
  it("requires active actor and exact production permission, not order permission", () => {
    expect(authorizeBusinessAction(null, A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
    expect(authorizeBusinessAction(actor({ isActive: false }), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
    expect(authorizeBusinessAction(actor({ permissions: [PERMISSIONS.ORDER.VIEW_ENTIRE] }), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
  });

  it("allows view by permission and constrains sales to own records", () => {
    expect(authorizeBusinessAction(actor(), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(true);
    expect(authorizeBusinessAction(actor({ id: 4 }), A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(false);
  });

  it("requires owner for cut order and track switching even for admin", () => {
    const admin = actor({ id: 5, roleSlug: "admin", permissions: [PERMISSIONS.PRODUCTION.CREATE_CUT_ORDER] });
    expect(authorizeBusinessAction(admin, A.PRODUCTION.CREATE_CUT_ORDER, context).allowed).toBe(false);
    expect(authorizeBusinessAction(admin, A.PRODUCTION.CREATE_CUT_ORDER, atStage("AWAITING_CUT_ORDER")).allowed).toBe(false);
    expect(authorizeBusinessAction(admin, A.PRODUCTION.SWITCH_TRACK, atStage("CUT_ORDER_CREATED", { nextTrack: "CUTTING" })).allowed).toBe(false);

    const owned = { kind: "record" as const, record: { ...record, orderStatus: "NO_STOCK" as const, createdById: 3, activeCase: null } };
    const ownerAdmin = { ...admin, id: 3 };
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.CREATE_CUT_ORDER, owned).allowed).toBe(true);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.CREATE_CUT_ORDER, atStage("AWAITING_CUT_ORDER")).allowed).toBe(true);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.CREATE_CUT_ORDER, atStage("CUT_ORDER_CREATED", { nextTrack: "PULLING" })).allowed).toBe(false);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.SWITCH_TRACK, atStage("CUT_ORDER_CREATED", { nextTrack: "CUTTING" })).allowed).toBe(true);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.SWITCH_TRACK, atStage("CUTTING")).allowed).toBe(true);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.SWITCH_TRACK, atStage("PULLING")).allowed).toBe(true);
    expect(authorizeBusinessAction(ownerAdmin, A.PRODUCTION.SWITCH_TRACK, atStage("STOCK_READY")).allowed).toBe(false);
  });

  it("enforces V2 branch routing for coordinator, procurement, and warehouse", () => {
    const procurement = actor({ id: 14, roleSlug: "procurement", permissions: [PERMISSIONS.PRODUCTION.START_PULLING] });
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.START_PULLING, atStage("CUT_ORDER_CREATED", { nextTrack: "PULLING" })).allowed).toBe(true);
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.START_PULLING, atStage("CUT_ORDER_CREATED", { nextTrack: "CUTTING" })).allowed).toBe(false);
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.START_PULLING, atStage("PULLING")).allowed).toBe(false);

    const warehouse = actor({ id: 15, roleSlug: "warehouse", permissions: [PERMISSIONS.PRODUCTION.UPLOAD_RECEIPT, PERMISSIONS.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT] });
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.UPLOAD_RECEIPT, atStage("PULLING")).allowed).toBe(true);
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, atStage("PULLING")).allowed).toBe(true);
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.UPLOAD_RECEIPT, atStage("CUTTING")).allowed).toBe(false);
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, atStage("CUT_ORDER_CREATED", { nextTrack: "PULLING" })).allowed).toBe(false);

    const coordinator = actor({
      id: 20,
      roleSlug: "coordinator",
      permissions: [
        PERMISSIONS.ORDER.VIEW_DETAIL,
        PERMISSIONS.ORDER.VIEW_ENTIRE,
        PERMISSIONS.PRODUCTION.MARK_NO_STOCK,
        PERMISSIONS.PRODUCTION.START_CUTTING,
        PERMISSIONS.PRODUCTION.FINISH_CUTTING,
      ],
    });
    const scoped = { ...coordinator, permissions: [PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.PRODUCTION.MARK_NO_STOCK] };
    const created: ProductionActionContext = { kind: "record", record: { ...record, orderStatus: "CREATED", activeCase: null } };
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.MARK_NO_STOCK, created).allowed).toBe(true);
    expect(authorizeBusinessAction(scoped, A.PRODUCTION.MARK_NO_STOCK, created).allowed).toBe(false);
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.START_CUTTING, atStage("CUT_ORDER_CREATED", { nextTrack: "CUTTING" })).allowed).toBe(true);
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.START_CUTTING, atStage("CUT_ORDER_CREATED", { nextTrack: "PULLING" })).allowed).toBe(false);
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.FINISH_CUTTING, atStage("CUTTING")).allowed).toBe(true);
    expect(authorizeBusinessAction(coordinator, A.PRODUCTION.FINISH_CUTTING, atStage("PULLING")).allowed).toBe(false);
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

  it("scopes procurement to CUT_ORDER_CREATED(PULLING), PULLING, STOCK_READY and warehouse to PULLING, STOCK_READY", () => {
    const procurement = actor({ id: 14, roleSlug: "procurement" });
    const procDecision = authorizeBusinessAction(procurement, A.PRODUCTION.VIEW_QUEUE, { kind: "queue" });
    expect(procDecision.allowed).toBe(true);
    if (procDecision.scope.kind === "production") {
      expect(compileProductionScopeWhere(procurement, procDecision.scope)).toMatchObject({ AND: [
        { id: { gt: 0 }, createdById: { gt: 0 } },
        { productionCases: { some: {
          closedAt: null, cycle: { gt: 0 },
          OR: [
            { stage: "CUT_ORDER_CREATED", nextTrack: "PULLING" },
            { stage: { in: ["PULLING", "STOCK_READY"] } },
          ],
        } } },
      ] });
    }
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.VIEW_DETAIL, atStage("AWAITING_CUT_ORDER")).allowed).toBe(false);
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.VIEW_DETAIL, atStage("CUT_ORDER_CREATED", { nextTrack: "CUTTING" })).allowed).toBe(false);
    expect(authorizeBusinessAction(procurement, A.PRODUCTION.VIEW_DETAIL, atStage("CUT_ORDER_CREATED", { nextTrack: "PULLING" })).allowed).toBe(true);

    const warehouse = actor({ id: 15, roleSlug: "warehouse" });
    const whDecision = authorizeBusinessAction(warehouse, A.PRODUCTION.VIEW_QUEUE, { kind: "queue" });
    expect(whDecision.allowed).toBe(true);
    if (whDecision.scope.kind === "production") {
      expect(compileProductionScopeWhere(warehouse, whDecision.scope)).toMatchObject({ AND: [
        { id: { gt: 0 }, createdById: { gt: 0 } },
        { productionCases: { some: {
          closedAt: null, cycle: { gt: 0 },
          stage: { in: ["PULLING", "STOCK_READY"] },
        } } },
      ] });
    }
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.VIEW_DETAIL, atStage("CUT_ORDER_CREATED", { nextTrack: "PULLING" })).allowed).toBe(false);
    expect(authorizeBusinessAction(warehouse, A.PRODUCTION.VIEW_DETAIL, context).allowed).toBe(true);
  });

  it("requires the distinct dashboard grant as well as production view and retains actor scope", () => {
    const dashboardPermission = PERMISSIONS.PRODUCTION.DASHBOARD_VIEW;
    const warehouse = actor({ id: 15, roleSlug: "warehouse", permissions: [
      PERMISSIONS.PRODUCTION.VIEW, dashboardPermission,
    ] });
    const dashboard = authorizeBusinessAction(warehouse, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" });
    expect(dashboard.allowed).toBe(true);
    expect(dashboard.scope).toMatchObject({ kind: "production", activeStages: ["PULLING", "STOCK_READY"] });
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
    [A.PRODUCTION.MARK_NO_STOCK, p.MARK_NO_STOCK, p.START_CUTTING, coordinator, created],
    [A.PRODUCTION.CREATE_CUT_ORDER, p.CREATE_CUT_ORDER, p.VIEW, actor(), atStage("AWAITING_CUT_ORDER")],
    [A.PRODUCTION.SWITCH_TRACK, p.CREATE_CUT_ORDER, p.VIEW, actor(), atStage("CUTTING")],
    [A.PRODUCTION.START_CUTTING, p.START_CUTTING, p.FINISH_CUTTING, coordinator, atStage("CUT_ORDER_CREATED", { nextTrack: "CUTTING" })],
    [A.PRODUCTION.FINISH_CUTTING, p.FINISH_CUTTING, p.START_CUTTING, coordinator, atStage("CUTTING")],
    [A.PRODUCTION.VIEW_SUPPLIERS, p.VIEW_SUPPLIERS, p.CREATE_SUPPLIER, procurement, catalog],
    [A.PRODUCTION.CREATE_SUPPLIER, p.CREATE_SUPPLIER, p.VIEW_SUPPLIERS, procurement, catalog],
    [A.PRODUCTION.START_PULLING, p.START_PULLING, p.START_CUTTING, procurement, atStage("CUT_ORDER_CREATED", { nextTrack: "PULLING" })],
    [A.PRODUCTION.UPLOAD_RECEIPT, p.UPLOAD_RECEIPT, p.CONFIRM_WAREHOUSE_RECEIPT, warehouse, atStage("PULLING")],
    [A.PRODUCTION.CONFIRM_WAREHOUSE_RECEIPT, p.CONFIRM_WAREHOUSE_RECEIPT, p.UPLOAD_RECEIPT, warehouse, atStage("PULLING")],
  ] as const;

  it("keeps supplier catalog capability codes distinct and requires supplier_catalog context", () => {
    expect(authorizeBusinessAction(actor({ permissions: [p.VIEW] }), A.PRODUCTION.CREATE_SUPPLIER, catalog).allowed).toBe(false);
    expect(authorizeBusinessAction(actor({ permissions: [p.VIEW_SUPPLIERS] }), A.PRODUCTION.VIEW_SUPPLIERS, catalog).allowed).toBe(true);
    expect(authorizeBusinessAction(actor({ permissions: [p.VIEW_SUPPLIERS] }), A.PRODUCTION.VIEW_SUPPLIERS, { kind: "queue" }).allowed).toBe(false);
  });

  it.each(checks)("%s needs its own production grant", (action, expected, other, subject, input) => {
    expect(authorizeBusinessAction({ ...subject, permissions: [...broadOrderPermissions, expected] }, action, input).allowed).toBe(true);
    expect(authorizeBusinessAction({ ...subject, permissions: [...broadOrderPermissions, other] }, action, input).allowed).toBe(false);
    expect(authorizeBusinessAction({ ...subject, permissions: broadOrderPermissions }, action, input).allowed).toBe(false);
    expect(authorizeBusinessAction({ ...subject, permissions: [] }, action, input).allowed).toBe(false);
  });

  it("blocks WAREHOUSE_RECEIPT deletion outside PULLING without ORDER.UPDATE_INFOR", () => {
    const wh = actor({ id: 15, roleSlug: "warehouse", permissions: [PERMISSIONS.ORDER.VIEW, PERMISSIONS.ORDER.VIEW_ENTIRE] });
    const baseCtx = { createdById: 3, deliveryPersonId: 8, paymentStatus: "CASH" as const, uploadedById: 15, photoKind: "WAREHOUSE_RECEIPT" as const, paymentEvidenceCount: 0 };
    expect(authorizeBusinessAction(wh, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "PULLING" }).allowed).toBe(true);
    expect(authorizeBusinessAction(wh, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "STOCK_READY" }).allowed).toBe(false);
    const coord = { ...wh, roleSlug: "coordinator", permissions: [...wh.permissions, PERMISSIONS.ORDER.UPDATE_INFOR] };
    expect(authorizeBusinessAction(coord, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "STOCK_READY" }).allowed).toBe(true);
  });

  it("allows warehouse without ORDER.VIEW_ENTIRE to delete only its own WAREHOUSE_RECEIPT photo during PULLING", () => {
    const wh = actor({
      id: 15,
      roleSlug: "warehouse",
      permissions: [PERMISSIONS.ORDER.VIEW, PERMISSIONS.ORDER.VIEW_DETAIL, PERMISSIONS.PRODUCTION.UPLOAD_RECEIPT],
    });
    const baseCtx = { createdById: 3, deliveryPersonId: null, paymentStatus: "NOT_CONFIRMED" as const, uploadedById: 15, photoKind: "WAREHOUSE_RECEIPT" as const, paymentEvidenceCount: 0 };
    expect(authorizeBusinessAction(wh, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "PULLING" }).allowed).toBe(true);
    expect(authorizeBusinessAction(wh, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "STOCK_READY" }).allowed).toBe(false);
    expect(authorizeBusinessAction(wh, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "PULLING", uploadedById: 99 }).allowed).toBe(false);
    expect(authorizeBusinessAction(wh, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "PULLING", photoKind: "BEFORE_DELIVERY" }).allowed).toBe(false);
    expect(authorizeBusinessAction({ ...wh, permissions: [PERMISSIONS.ORDER.VIEW_DETAIL] }, A.ORDER.PHOTO_DELETE, { ...baseCtx, orderStatus: "PULLING" }).allowed).toBe(false);
  });
});
