import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrderStatus } from "@prisma/client";
import { BUSINESS_ACTIONS as A } from "@/lib/authorization/business-actions";
import { assignDriverCommand } from "./assignDriver";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(), lock: vi.fn(), authorize: vi.fn(), requireActor: vi.fn(),
}));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({ authorizeBusinessAction: mocks.authorize }));
vi.mock("./orderMutationConcurrency", () => ({
  lockOrderForMutation: mocks.lock,
  resolveOrderMutationVersion: (input: { currentVersion: number; requestedVersion: number; semanticSnapshotMatches: boolean }) => {
    if (input.currentVersion === input.requestedVersion || input.semanticSnapshotMatches) return { success: true, message: "ok", data: input.currentVersion };
    return { success: false, error: { code: "VERSION_CONFLICT", message: "version conflict" } };
  },
}));
vi.mock("./mutationSupport", () => ({ publishCommittedOrderMutation: vi.fn() }));
vi.mock("@/modules/notifications/events/orderEvents", () => ({ deriveOrderNotificationEvents: vi.fn() }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../runOrderOperation", () => ({ runOrderOperation: (_name: string, callback: () => unknown) => callback() }));

const order = (orderStatus: OrderStatus = OrderStatus.PREPARED, deliveryPersonId: number | null = null) => ({
  id: 12, orderCode: "BH00012", createdById: 3, deliveryPersonId, orderStatus,
  paymentStatus: "UNPAID", version: 8,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireActor.mockResolvedValue({ id: 7, name: "Driver", isActive: true, roleSlug: "delivery", permissions: [] });
  mocks.authorize.mockReturnValue({ allowed: true });
  mocks.lock.mockImplementation(async (_tx, id) => id === 12 ? order() : null);
  mocks.transaction.mockImplementation(async (callback) => callback({ order: { updateMany: vi.fn() } }));
});

describe("assignDriverCommand claim/unclaim guards", () => {
  it("locks and rereads before rejecting a stale expected assignee", async () => {
    mocks.lock.mockResolvedValue(order(OrderStatus.PREPARED, 9));
    const result = await assignDriverCommand({ orderId: 12, driverIdOrNull: null, expectedDeliveryPersonId: 7, version: 8 });
    expect(mocks.lock).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ success: false, error: { code: "VERSION_CONFLICT" } });
  });

  it.each([OrderStatus.DELIVERING, OrderStatus.DELIVERED, OrderStatus.CANCELLED])("rejects assignment changes in terminal/in-progress status %s", async (status) => {
    mocks.lock.mockResolvedValue(order(status));
    const result = await assignDriverCommand({ orderId: 12, driverIdOrNull: 7, expectedDeliveryPersonId: null, version: 8 });
    expect(mocks.lock).toHaveBeenCalledOnce();
    expect(result.success).toBe(false);
  });

  it("persists the first claim and never overwrites it when a second driver opens the same version", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const createLog = vi.fn().mockResolvedValue({ id: 21 });
    mocks.transaction.mockImplementation(async (callback) => callback({
      order: { updateMany }, user: { findFirst: vi.fn().mockResolvedValue({ id: 7 }) }, orderStatusLog: { create: createLog },
    }));
    const { prepareOrderNotifications } = await import("@/modules/notifications/persistence/prepareNotifications");
    vi.mocked(prepareOrderNotifications).mockResolvedValue({ recipients: [], pushDeliveryIds: [] });
    mocks.lock.mockResolvedValueOnce(order()).mockResolvedValueOnce({ ...order(OrderStatus.PREPARED, 7), version: 9 });
    const payload = { orderId: 12, version: 8, expectedDeliveryPersonId: null };
    await expect(assignDriverCommand({ ...payload, driverIdOrNull: 7 })).resolves.toMatchObject({ success: true, data: { version: 9 } });
    mocks.requireActor.mockResolvedValue({ id: 9, name: "Second driver" });
    await expect(assignDriverCommand({ ...payload, driverIdOrNull: 9 })).resolves.toMatchObject({ success: false });
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({ where: { id: 12, version: 8 }, data: { deliveryPersonId: 7, version: { increment: 1 } } });
    expect(createLog).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: expect.objectContaining({ changedById: 7, oldDeliveryPersonId: null, newDeliveryPersonId: 7 }) }));
  });

  it("routes unclaim of another driver's assignment through dispatcher authorization, never self-unclaim", async () => {
    mocks.lock.mockResolvedValue(order(OrderStatus.PREPARED, 9));
    mocks.authorize.mockReturnValue({ allowed: false });
    const result = await assignDriverCommand({ orderId: 12, driverIdOrNull: null, expectedDeliveryPersonId: 9, version: 8 });
    expect(mocks.authorize).toHaveBeenCalledWith(expect.anything(), A.ORDER.DELIVERY_ASSIGN, expect.objectContaining({ targetDeliveryPersonId: null }));
    expect(result.success).toBe(false);
  });
});
