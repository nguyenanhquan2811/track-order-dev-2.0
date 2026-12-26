import { describe, expect, it } from "vitest";
import { OrderStatus, PaymentStatus } from "@prisma/client";
import type { Actor } from "@/modules/authz/domain/actor";
import {
  buildOrderListWhere,
  decodeOrderCursor,
  encodeOrderCursor,
} from "@/modules/orders/application/queries/getOrderList";

function actor(overrides: Partial<Actor> = {}): Actor {
  return {
    id: 2,
    name: "Sales",
    phone: "0002",
    roleId: 2,
    roleSlug: "sales",
    permissions: ["order:view", "order:create"],
    isActive: true,
    ...overrides,
  };
}

function filters(result: ReturnType<typeof buildOrderListWhere>) {
  expect(result.success).toBe(true);
  return result.success ? result.data.where.AND as object[] : [];
}

describe("order list WHERE composition", () => {
  it("keeps visibility and search in separate AND clauses", () => {
    const result = buildOrderListWhere(actor(), { search: "BH123" });
    expect(filters(result)).toEqual([
      { OR: [{ createdById: 2 }, { deliveryPersonId: 2 }] },
      {
        OR: [
          { orderCode: { contains: "BH123", mode: "insensitive" } },
          { customerName: { contains: "BH123", mode: "insensitive" } },
        ],
      },
    ]);
  });

  it("does not weaken delivery visibility when adding filters", () => {
    const driver = actor({ id: 3, roleSlug: "delivery", permissions: ["order:view", "order:update:delivery"] });
    const result = buildOrderListWhere(driver, { status: OrderStatus.PREPARED, ownByMe: "notassigned" });
    expect(filters(result)[0]).toEqual({
      OR: [{ createdById: 3 }, { deliveryPersonId: 3 }, { deliveryPersonId: null }],
    });
    expect(filters(result)).toContainEqual({ deliveryPersonId: null });
    expect(filters(result)).toContainEqual({ orderStatus: OrderStatus.PREPARED });
  });

  it("includes active production queue scope for procurement and warehouse in order list", () => {
    const procurement = actor({
      id: 6,
      roleSlug: "procurement",
      permissions: ["order:view", "production:view", "production:start_pulling"],
    });
    const warehouse = actor({
      id: 7,
      roleSlug: "warehouse",
      permissions: ["order:view", "production:view", "production:confirm_warehouse_receipt"],
    });

    expect(filters(buildOrderListWhere(procurement, {}))[0]).toMatchObject({
      OR: [
        { createdById: 6 },
        { deliveryPersonId: 6 },
        {
          AND: expect.arrayContaining([
            expect.objectContaining({
              productionCases: expect.anything(),
            }),
          ]),
        },
      ],
    });
    expect(filters(buildOrderListWhere(warehouse, {}))[0]).toMatchObject({
      OR: [
        { createdById: 7 },
        { deliveryPersonId: 7 },
        {
          AND: expect.arrayContaining([
            expect.objectContaining({
              productionCases: {
                some: {
                  closedAt: null,
                  cycle: { gt: 0 },
                  stage: { in: ["PULLING", "STOCK_READY"] },
                },
              },
            }),
          ]),
        },
      ],
    });
  });

  it("maps completed, action-needed, paid and unpaid task filters", () => {
    expect(filters(buildOrderListWhere(actor(), { taskStatus: "completed" })))
      .toContainEqual({ orderStatus: { in: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] } });
    expect(filters(buildOrderListWhere(actor(), { taskStatus: "action_needed" })))
      .toContainEqual({ orderStatus: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] } });
    expect(filters(buildOrderListWhere(actor(), { taskStatus: "paid" })))
      .toContainEqual({ parentOrderId: null, paymentStatus: { in: [PaymentStatus.PAID, PaymentStatus.CASH] } });
    expect(filters(buildOrderListWhere(actor(), { taskStatus: "unpaid" })))
      .toContainEqual({
        parentOrderId: null,
        paymentStatus: {
          in: [PaymentStatus.NOT_CONFIRMED, PaymentStatus.PAY_LATER, PaymentStatus.DEBT, PaymentStatus.AWAIT_APPROVAL],
        },
      });
  });

  it("uses Vietnam start-inclusive/end-exclusive date boundaries", () => {
    const result = buildOrderListWhere(actor(), { startDate: "2026-01-01", endDate: "2026-01-31" });
    expect(filters(result)).toContainEqual({
      createdAt: {
        gte: new Date("2025-12-31T17:00:00.000Z"),
        lt: new Date("2026-01-31T17:00:00.000Z"),
      },
    });
  });

  it("combines SLA with non-terminal status", () => {
    const now = new Date("2026-08-17T00:00:00Z");
    expect(filters(buildOrderListWhere(actor(), { sla: "late" }, now))).toContainEqual({
      slaDeadline: { lt: now },
      orderStatus: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] },
    });
  });

  it("validates and clamps page input at the schema boundary", () => {
    const valid = buildOrderListWhere(actor(), { take: "25" as unknown as number });
    expect(valid.success && valid.data.input.take).toBe(25);
    expect(buildOrderListWhere(actor(), { take: 101 })).toMatchObject({
      success: false,
      error: { code: "INVALID_INPUT" },
    });
  });

  it("treats empty query-string filters as omitted", () => {
    const result = buildOrderListWhere(actor(), {
      search: "",
      ownByMe: "",
      taskStatus: "",
      status: "",
      paymentStatus: "",
      orderType: "",
      orderDelivery: "",
      startDate: "",
      endDate: "",
      sla: "",
      cursor: "",
      take: "",
    });

    expect(result.success && result.data.input).toEqual({ take: 50 });
    expect(filters(result)).toEqual([
      { OR: [{ createdById: 2 }, { deliveryPersonId: 2 }] },
    ]);
  });

  it("filters by supplier, delivery person, creator, cut order text, and notes respecting column permissions", () => {
    const supplierId = "c000000000000000000000050";
    const fullActor = actor({
      id: 1,
      roleSlug: "admin",
      permissions: ["order:view", "order:view:entire"],
    });
    const fullFilters = filters(
      buildOrderListWhere(fullActor, {
        supplierId,
        deliveryPersonId: "8",
        createdById: "4",
        cutOrder: "C150",
        note: "gọi trước",
      }),
    );

    expect(fullFilters).toContainEqual({
      productionCases: { some: { supplierId } },
    });
    expect(fullFilters).toContainEqual({ deliveryPersonId: 8 });
    expect(fullFilters).toContainEqual({ createdById: 4 });
    expect(fullFilters).toContainEqual({
      productionCases: {
        some: {
          OR: [
            { cutOrderText: { contains: "C150", mode: "insensitive" } },
            { requestedSlaText: { contains: "C150", mode: "insensitive" } },
          ],
        },
      },
    });
    expect(fullFilters).toContainEqual({
      OR: [
        { salesNote: { contains: "gọi trước", mode: "insensitive" } },
        { dispatchNote: { contains: "gọi trước", mode: "insensitive" } },
        { procurementNote: { contains: "gọi trước", mode: "insensitive" } },
      ],
    });

    expect(filters(buildOrderListWhere(fullActor, { supplierId: "none", deliveryPersonId: "unassigned" }))).toEqual([
      {},
      { productionCases: { some: {}, every: { supplierId: null } } },
      { deliveryPersonId: null },
    ]);
  });

  it("ignores supplier, creator, deliveryPerson, and cutOrder filters when actor lacks those column permissions", () => {
    const restricted = actor({
      id: 9,
      roleSlug: "custom",
      permissions: ["order:view"],
    });
    const result = buildOrderListWhere(restricted, {
      supplierId: "c000000000000000000000050",
      deliveryPersonId: "8",
      createdById: "4",
      cutOrder: "C150",
      note: "lưu ý",
    });

    expect(filters(result)).toEqual([
      { OR: [{ createdById: 9 }, { deliveryPersonId: 9 }] },
      {
        OR: [
          { salesNote: { contains: "lưu ý", mode: "insensitive" } },
          { dispatchNote: { contains: "lưu ý", mode: "insensitive" } },
          { procurementNote: { contains: "lưu ý", mode: "insensitive" } },
        ],
      },
    ]);
  });
});

describe("stable composite cursor", () => {
  it("round-trips createdAt and id", () => {
    const createdAt = new Date("2026-08-17T09:15:00.000Z");
    const encoded = encodeOrderCursor({ createdAt, id: 42 });
    expect(decodeOrderCursor(encoded)).toEqual({ createdAt: createdAt.toISOString(), id: 42 });
  });

  it("adds the same-timestamp id tie-breaker", () => {
    const createdAt = new Date("2026-08-17T09:15:00.000Z");
    const cursor = encodeOrderCursor({ createdAt, id: 42 });
    expect(filters(buildOrderListWhere(actor(), { cursor }))).toContainEqual({
      OR: [
        { createdAt: { lt: createdAt } },
        { createdAt, id: { lt: 42 } },
      ],
    });
  });

  it("fails closed for malformed cursors", () => {
    expect(decodeOrderCursor("not-a-cursor")).toBeNull();
    expect(buildOrderListWhere(actor(), { cursor: "not-a-cursor" })).toMatchObject({
      success: false,
      error: { code: "INVALID_CURSOR" },
    });
  });
});
