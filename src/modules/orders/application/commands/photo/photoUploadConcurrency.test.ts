import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrderDelivery, OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  lockOrder: vi.fn(),
  lockPaths: vi.fn(),
  photoFindMany: vi.fn(),
  photoFindUnique: vi.fn(),
  photoCount: vi.fn(),
  photoCreateMany: vi.fn(),
  photoDelete: vi.fn(),
  logCreate: vi.fn(),
  storageInfo: vi.fn(),
  storageRemove: vi.fn(),
}));

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("../orderMutationConcurrency", () => ({ lockOrderForMutation: mocks.lockOrder }));
vi.mock("./photoUploadConcurrency", () => ({ lockPhotoUploadPaths: mocks.lockPaths }));
vi.mock("@/infrastructure/db", () => ({ prisma: {
  $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({
    deliveryPhoto: {
      findMany: mocks.photoFindMany,
      findUnique: mocks.photoFindUnique,
      count: mocks.photoCount,
      createMany: mocks.photoCreateMany,
      delete: mocks.photoDelete,
    },
    orderStatusLog: { create: mocks.logCreate },
  })),
} }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseAdmin: { storage: {
  from: () => ({ info: mocks.storageInfo, remove: mocks.storageRemove }),
} } }));
vi.mock("@/modules/orders/application/commands/mutationSupport", () => ({ publishCommittedOrderMutation: vi.fn() }));
vi.mock("@/modules/notifications/events/orderLifecycleEvents", () => ({ buildOrderPaymentEvent: vi.fn() }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: vi.fn() }));

import { finalizeUploadsCommand } from "./finalizeUploads";
import { discardUploadsCommand } from "./discardUploads";
import { deletePhotoCommand } from "./deletePhoto";

const actor = {
  id: 7,
  name: "Driver",
  roleId: 2,
  roleSlug: "delivery",
  isActive: true,
  permissions: [PERMISSIONS.ORDER.UPDATE_DELIVERY],
};
const path = "orders/10/AFTER_DELIVERY/7-proof.jpg";
const order = {
  id: 10,
  orderCode: "BH10",
  createdById: 2,
  deliveryPersonId: 7,
  orderStatus: OrderStatus.DELIVERING,
  paymentStatus: PaymentStatus.CASH,
  orderDelivery: OrderDelivery.DELIVERY,
  version: 3,
};
const finalizeInput = {
  orderId: 10,
  uploads: [{
    path,
    photoType: PhotoType.AFTER_DELIVERY,
    mimeType: "image/jpeg",
    sizeBytes: 100,
  }],
};
const discardInput = {
  orderId: 10,
  uploads: [{ path, photoType: PhotoType.AFTER_DELIVERY }],
};

describe("delivery photo finalize/discard concurrency guards", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireActor.mockResolvedValue(actor);
    mocks.lockOrder.mockResolvedValue(order);
    mocks.lockPaths.mockResolvedValue(undefined);
    mocks.photoFindMany.mockResolvedValue([]);
    mocks.photoCreateMany.mockResolvedValue({ count: 1 });
    mocks.photoCount.mockResolvedValue(0);
    mocks.photoDelete.mockResolvedValue({});
    mocks.logCreate.mockResolvedValue({ id: 1 });
    mocks.storageInfo.mockResolvedValue({
      data: { metadata: { size: 100, mimetype: "image/jpeg" } },
      error: null,
    });
    mocks.storageRemove.mockResolvedValue({ error: null });
  });

  it("locks order and paths before verifying and committing a finalized photo", async () => {
    const sequence: string[] = [];
    mocks.lockOrder.mockImplementation(async () => { sequence.push("order-lock"); return order; });
    mocks.lockPaths.mockImplementation(async () => { sequence.push("path-lock"); });
    mocks.storageInfo.mockImplementation(async () => {
      sequence.push("storage-info");
      return { data: { metadata: { size: 100, mimetype: "image/jpeg" } }, error: null };
    });
    mocks.photoCreateMany.mockImplementation(async () => { sequence.push("photo-create"); return { count: 1 }; });

    await expect(finalizeUploadsCommand(finalizeInput)).resolves.toMatchObject({ success: true });
    expect(sequence).toEqual(["order-lock", "path-lock", "storage-info", "photo-create"]);
  });

  it("rejects finalize using the current locked assignee", async () => {
    mocks.lockOrder.mockResolvedValue({ ...order, deliveryPersonId: 8 });

    await expect(finalizeUploadsCommand(finalizeInput)).resolves.toMatchObject({
      success: false,
      error: { code: "FORBIDDEN" },
    });
    expect(mocks.storageInfo).not.toHaveBeenCalled();
    expect(mocks.photoCreateMany).not.toHaveBeenCalled();
  });

  it("does not discard an object that is finalized after acquiring the same path lock", async () => {
    mocks.photoFindMany.mockResolvedValue([{ filePath: path }]);

    await expect(discardUploadsCommand(discardInput)).resolves.toMatchObject({
      success: true,
      data: { removed: 0 },
    });
    expect(mocks.lockPaths).toHaveBeenCalledWith(expect.anything(), [path]);
    expect(mocks.storageRemove).not.toHaveBeenCalled();
  });

  it("holds authorization and path locks through removal of a temporary object", async () => {
    const sequence: string[] = [];
    mocks.lockOrder.mockImplementation(async () => { sequence.push("order-lock"); return order; });
    mocks.lockPaths.mockImplementation(async () => { sequence.push("path-lock"); });
    mocks.photoFindMany.mockImplementation(async () => { sequence.push("photo-query"); return []; });
    mocks.storageRemove.mockImplementation(async () => { sequence.push("storage-remove"); return { error: null }; });

    await expect(discardUploadsCommand(discardInput)).resolves.toMatchObject({ success: true });
    expect(sequence).toEqual(["order-lock", "path-lock", "photo-query", "storage-remove"]);
  });

  it("rechecks photo deletion against the order snapshot read after locking", async () => {
    mocks.photoFindUnique
      .mockResolvedValueOnce({ orderId: order.id })
      .mockResolvedValueOnce({
        id: 4,
        orderId: order.id,
        photoType: PhotoType.AFTER_DELIVERY,
        uploadedById: actor.id,
        filePath: path,
      });
    mocks.lockOrder.mockResolvedValue({ ...order, orderStatus: OrderStatus.DELIVERED });

    await expect(deletePhotoCommand({ photoId: 4 })).resolves.toMatchObject({
      success: false,
      error: { code: "FORBIDDEN" },
    });
    expect(mocks.photoDelete).not.toHaveBeenCalled();
  });
});
