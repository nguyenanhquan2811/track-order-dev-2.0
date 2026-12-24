import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/modules/authz/domain/actor";
import { PERMISSIONS as P } from "@/permissions/registry";

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/infrastructure/db", () => ({ prisma: { order: { findMany: mocks.findMany } } }));

import { getOrderList } from "./getOrderList";

const makeActor = (roleSlug: string, permissions: string[]): Actor => ({
  id: 11,
  name: "Test",
  phone: "0900000000",
  roleId: 1,
  roleSlug,
  permissions,
  isActive: true,
});

const rawRow = {
  id: 1,
  version: 2,
  orderCode: "BH00001",
  customerName: "Khách A",
  deliveryAddress: "123 Lê Lợi",
  orderType: "NORMAL4",
  orderDelivery: "DELIVERY",
  orderStatus: "CUTTING",
  paymentStatus: "DEBT",
  slaDeadline: new Date("2026-12-25T10:00:00.000Z"),
  createdAt: new Date("2026-12-24T05:00:00.000Z"),
  salesNote: "Ghi chú BH",
  dispatchNote: "Ghi chú ĐP",
  procurementNote: "Ghi chú Thu mua",
  createdBy: { name: "Sale 1" },
  deliveryPerson: { id: 5, name: "Shipper 1" },
  productionCases: [
    {
      cycle: 2,
      closedAt: null,
      cutOrderText: "Cắt 2 cuộn",
      requestedSlaText: "Trước 14h",
      supplier: { name: "NCC Hoà Phát" },
    },
  ],
};

describe("getOrderList column projection and masking", () => {
  beforeEach(() => {
    mocks.findMany.mockReset();
    mocks.findMany.mockResolvedValue([rawRow]);
  });

  it("skips productionCases join and masks disallowed fields for delivery", async () => {
    const driver = makeActor("delivery", [P.ORDER.VIEW, P.ORDER.UPDATE_DELIVERY]);
    const result = await getOrderList(driver, {});

    const select = mocks.findMany.mock.calls[0][0].select;
    expect(select.productionCases).toBeUndefined();
    expect(select.paymentStatus).toBeUndefined();
    expect(select.createdBy).toBeUndefined();
    expect(select.salesNote).toBe(true);
    expect(select.dispatchNote).toBe(true);
    expect(select.procurementNote).toBe(true);
    expect(select.deliveryAddress).toBe(true);

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.orders[0]).toMatchObject({
      salesNote: "Ghi chú BH",
      dispatchNote: "Ghi chú ĐP",
      procurementNote: "Ghi chú Thu mua",
      paymentStatus: null,
      createdBy: null,
      latestProductionCase: null,
    });
  });

  it("selects latest production case and masks delivery info for procurement", async () => {
    const procurement = makeActor("procurement", [P.ORDER.VIEW, P.PRODUCTION.VIEW]);
    const result = await getOrderList(procurement, {});

    const select = mocks.findMany.mock.calls[0][0].select;
    expect(select.deliveryAddress).toBeUndefined();
    expect(select.orderDelivery).toBeUndefined();
    expect(select.paymentStatus).toBeUndefined();
    expect(select.productionCases).toEqual({
      orderBy: { cycle: "desc" },
      take: 1,
      select: {
        cycle: true,
        closedAt: true,
        cutOrderText: true,
        requestedSlaText: true,
        supplier: { select: { name: true } },
      },
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.orders[0]).toMatchObject({
      deliveryAddress: null,
      orderDelivery: null,
      paymentStatus: null,
      latestProductionCase: {
        cycle: 2,
        closedAt: null,
        cutOrderText: "Cắt 2 cuộn",
        requestedSlaText: "Trước 14h",
        supplierName: "NCC Hoà Phát",
      },
    });
  });

  it("selects cut order fields without supplier for order:create-only role", async () => {
    const salesNoProd = makeActor("sales", [P.ORDER.VIEW, P.ORDER.CREATE]);
    const result = await getOrderList(salesNoProd, {});

    const select = mocks.findMany.mock.calls[0][0].select;
    expect(select.productionCases.select.supplier).toBeUndefined();
    expect(select.productionCases.select.cutOrderText).toBe(true);
    expect(select.productionCases.select.requestedSlaText).toBe(true);

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.orders[0]?.latestProductionCase).toMatchObject({
      cutOrderText: "Cắt 2 cuộn",
      requestedSlaText: "Trước 14h",
      supplierName: null,
    });
  });
});
