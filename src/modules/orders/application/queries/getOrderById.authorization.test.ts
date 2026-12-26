import { OrderStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/modules/authz";
import { PERMISSIONS as P } from "@/permissions/registry";
import { getOrderByIdScoped } from "./getOrderById";

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), sign: vi.fn() }));
// Keep the actual scoped predicate without loading the Auth.js session runtime.
vi.mock("@/modules/authz", async () => ({
  buildOrderVisibilityWhere: (await import("@/modules/authz/policies/orderVisibility")).buildOrderVisibilityWhere,
}));
vi.mock("@/infrastructure/db", () => ({ prisma: { order: { findFirst: mocks.findFirst } } }));
vi.mock("../../server/photoUrls", () => ({ signPhotoPaths: mocks.sign }));

const driver: Actor = {
  id: 7, name: "Fixture", phone: "", roleId: 4, roleSlug: "delivery", isActive: true,
  permissions: [P.ORDER.VIEW, P.ORDER.UPDATE_DELIVERY, P.ORDER.UPDATE_STATUS],
};
const order = {
  id: 42, createdById: 5, deliveryPersonId: null, orderStatus: OrderStatus.PREPARED,
  customerName: "Khách fixture", deliveryAddress: "Địa chỉ fixture", photos: [{ id: 1, filePath: "fixture.jpg" }],
  productionCases: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.sign.mockImplementation(async (photos: unknown[]) => ({ success: true, data: photos }));
});

describe("scoped order detail before and after claiming", () => {
  it.each(["admin", "coordinator"])("never narrows full %s detail scope to the delivery queue", async (roleSlug) => {
    const manager = { ...driver, roleSlug, permissions: [...driver.permissions, P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW_DETAIL] };
    mocks.findFirst.mockResolvedValue({ ...order, orderStatus: OrderStatus.CANCELLED });
    await expect(getOrderByIdScoped(manager, 42)).resolves.toMatchObject({ success: true });
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [{ id: 42 }, {}] } }));
  });

  it("includes queue rows in the scoped query and returns the existing full detail data", async () => {
    mocks.findFirst.mockResolvedValue(order);
    const result = await getOrderByIdScoped(driver, 42);
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [
      { id: 42 }, { OR: expect.arrayContaining([
        { deliveryPersonId: 7 },
        { deliveryPersonId: null, orderStatus: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED, OrderStatus.DELIVERING] } },
      ]) },
    ] } }));
    expect(result).toMatchObject({ success: true, data: { customerName: order.customerName, deliveryAddress: order.deliveryAddress } });
    expect(mocks.sign).toHaveBeenCalledWith(order.photos);
  });

  it.each([OrderStatus.CANCELLED, OrderStatus.DELIVERED, OrderStatus.DELIVERING])("denies unassigned %s even if a record is returned", async (orderStatus) => {
    mocks.findFirst.mockResolvedValue({ ...order, orderStatus });
    await expect(getOrderByIdScoped(driver, 42)).resolves.toMatchObject({ success: false });
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  it("allows own assignment and denies a row assigned to someone else", async () => {
    mocks.findFirst.mockResolvedValueOnce({ ...order, deliveryPersonId: 7 }).mockResolvedValueOnce({ ...order, deliveryPersonId: 9 });
    await expect(getOrderByIdScoped(driver, 42)).resolves.toMatchObject({ success: true });
    await expect(getOrderByIdScoped(driver, 42)).resolves.toMatchObject({ success: false });
    expect(mocks.sign).toHaveBeenCalledOnce();
  });

  it("does not expand the DB predicate or sign photos without the order view permission", async () => {
    mocks.findFirst.mockResolvedValue(order);
    await expect(getOrderByIdScoped({ ...driver, permissions: [P.ORDER.UPDATE_DELIVERY] }, 42)).resolves.toMatchObject({ success: false });
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [
      { id: 42 }, { OR: [{ createdById: 7 }, { deliveryPersonId: 7 }] },
    ] } }));
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  it("returns latestProductionCase for full detail viewers even after the case is closed, while keeping active fields null", async () => {
    const createdAt = new Date("2026-12-23T00:34:00.000Z");
    const closedAt = new Date("2026-12-23T01:30:00.000Z");
    const closedCase = {
      cycle: 1,
      stage: "STOCK_READY",
      nextTrack: "PULLING",
      cutOrderText: "C150-65x86 - 2R",
      requestedSlaText: "Trước 9h sáng",
      createdAt,
      updatedAt: closedAt,
      closedAt,
    };
    const manager = { ...driver, roleSlug: "coordinator", permissions: [...driver.permissions, P.ORDER.VIEW_ENTIRE, P.ORDER.VIEW_DETAIL] };
    mocks.findFirst.mockResolvedValue({ ...order, productionCases: [closedCase] });
    const managerResult = await getOrderByIdScoped(manager, 42);
    expect(managerResult).toMatchObject({
      success: true,
      data: {
        activeProductionStage: null,
        activeProductionNextTrack: null,
        latestProductionCase: closedCase,
      },
    });

    // Unassigned driver with pre-claim DELIVERY_DETAIL_VIEW only must not receive cut order content.
    mocks.findFirst.mockResolvedValue({ ...order, productionCases: [closedCase] });
    const preClaimResult = await getOrderByIdScoped(driver, 42);
    expect(preClaimResult).toMatchObject({
      success: true,
      data: {
        activeProductionStage: null,
        activeProductionNextTrack: null,
        latestProductionCase: null,
      },
    });
  });

  it("allows any active actor with order:view:detail to read any order including latestProductionCase without widening other scopes", async () => {
    const prodCase = {
      cycle: 1,
      stage: "PULLING",
      nextTrack: "PULLING",
      cutOrderText: "C150-65x86 - 2R",
      requestedSlaText: "Trước 9h sáng",
      createdAt: new Date("2026-12-23T00:34:00.000Z"),
      updatedAt: new Date("2026-12-23T01:30:00.000Z"),
      closedAt: null,
    };
    type FixtureRow = Omit<typeof order, "deliveryPersonId" | "orderStatus" | "productionCases"> & {
      deliveryPersonId: number | null;
      orderStatus: OrderStatus;
      productionCases: (typeof prodCase)[];
    };
    const cases: Array<{ label: string; actor: Actor; row: FixtureRow }> = [
      {
        label: "reassigned delivery driver",
        actor: { ...driver, permissions: [...driver.permissions, P.ORDER.VIEW_DETAIL] },
        row: { ...order, deliveryPersonId: 9, productionCases: [prodCase] },
      },
      {
        label: "delivery driver on unassigned delivered order",
        actor: { ...driver, permissions: [...driver.permissions, P.ORDER.VIEW_DETAIL] },
        row: { ...order, deliveryPersonId: null, orderStatus: OrderStatus.DELIVERED, productionCases: [prodCase] },
      },
      {
        label: "sales viewing another creator's order",
        actor: { ...driver, roleSlug: "sales", permissions: [P.ORDER.VIEW, P.ORDER.CREATE, P.ORDER.VIEW_DETAIL] },
        row: { ...order, createdById: 99, deliveryPersonId: 8, productionCases: [prodCase] },
      },
      {
        label: "warehouse without VIEW_ENTIRE",
        actor: { ...driver, roleSlug: "warehouse", permissions: [P.ORDER.VIEW, P.ORDER.VIEW_DETAIL, P.PRODUCTION.VIEW] },
        row: { ...order, createdById: 99, deliveryPersonId: 8, productionCases: [prodCase] },
      },
      {
        label: "procurement without VIEW_ENTIRE",
        actor: { ...driver, roleSlug: "procurement", permissions: [P.ORDER.VIEW, P.ORDER.VIEW_DETAIL, P.PRODUCTION.VIEW] },
        row: { ...order, createdById: 99, deliveryPersonId: 8, productionCases: [prodCase] },
      },
    ];

    for (const entry of cases) {
      mocks.findFirst.mockResolvedValueOnce(entry.row);
      const result = await getOrderByIdScoped(entry.actor, 42);
      expect(result, entry.label).toMatchObject({
        success: true,
        data: { latestProductionCase: prodCase },
      });
      expect(mocks.findFirst, entry.label).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { AND: [{ id: 42 }, {}] } }),
      );
    }
    expect(mocks.sign).toHaveBeenCalledTimes(cases.length);
  });

  it("keeps inactive and anonymous actors with order:view:detail denied", async () => {
    mocks.findFirst.mockResolvedValue(order);
    await expect(
      getOrderByIdScoped({ ...driver, isActive: false, permissions: [P.ORDER.VIEW_DETAIL] }, 42),
    ).resolves.toMatchObject({ success: false });
    await expect(
      getOrderByIdScoped({ ...driver, id: 0, permissions: [P.ORDER.VIEW_DETAIL] }, 42),
    ).resolves.toMatchObject({ success: false });
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  it("withholds internal/other-driver complaints from delivery drivers viewing a root order", async () => {
    const driverWithComplaintView: Actor = {
      ...driver,
      permissions: [...driver.permissions, P.ORDER.VIEW_DETAIL, P.COMPLAINT.VIEW],
    };
    mocks.findFirst.mockResolvedValue({
      ...order,
      orderStatus: OrderStatus.DELIVERED,
      deliveryPersonId: driver.id,
      complaints: [
        { id: 1, code: "KN1", replacementOrder: null },
        { id: 2, code: "KN2", replacementOrder: { id: 90, orderCode: "BH-42-KN2", orderStatus: OrderStatus.DELIVERING, deliveryPersonId: 99 } },
        { id: 3, code: "KN3", replacementOrder: { id: 91, orderCode: "BH-42-KN3", orderStatus: OrderStatus.DELIVERING, deliveryPersonId: driver.id } },
      ],
    });
    const res = await getOrderByIdScoped(driverWithComplaintView, 42);
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.complaints.map((c: { code: string }) => c.code)).toEqual(["KN3"]);
      expect(res.data.hasAnyComplaintHistory).toBe(true);
    }
  });
});
