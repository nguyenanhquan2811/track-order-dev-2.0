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
});
