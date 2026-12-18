import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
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

vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor, hasPermission: (actor: { permissions: string[] }, permission: string) => actor.permissions.includes(permission) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("../orderMutationConcurrency", () => ({ lockOrderForMutation: mocks.lockOrder }));
vi.mock("./photoUploadConcurrency", () => ({ lockPhotoUploadPaths: mocks.lockPaths }));
vi.mock("@/infrastructure/db", () => ({ prisma: {
  deliveryPhoto: { findUnique: vi.fn(async () => null) },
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
} }, createSupabaseAdminWithSignal: () => ({ storage: {
  from: () => ({ info: mocks.storageInfo, remove: mocks.storageRemove }),
} }) }));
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
      data: { size: 100, contentType: "image/jpeg" },
      error: null,
    });
    mocks.storageRemove.mockImplementation(async (paths: string[]) => ({
      data: paths.map((name) => ({ name })), error: null,
    }));
  });

  it("locks order and paths before verifying and committing a finalized photo", async () => {
    const sequence: string[] = [];
    mocks.lockOrder.mockImplementation(async () => { sequence.push("order-lock"); return order; });
    mocks.lockPaths.mockImplementation(async () => { sequence.push("path-lock"); });
    mocks.storageInfo.mockImplementation(async () => {
      sequence.push("storage-info");
      return { data: { size: 100, contentType: "image/jpeg" }, error: null };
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
  it("commits the original without a missing thumbnail and only cleans the unused companion", async () => {
    mocks.photoFindMany.mockResolvedValue([{ filePath: path, thumbnailPath: null }]);
    mocks.storageInfo.mockResolvedValueOnce({ data: { size: 100, contentType: "image/jpeg" }, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error("missing") });
    expect(await finalizeUploadsCommand({ ...finalizeInput, uploads: [{ ...finalizeInput.uploads[0], thumbnail: { mimeType: "image/jpeg", sizeBytes: 20 } }] }))
      .toMatchObject({ success: true });
    expect(mocks.photoCreateMany).toHaveBeenCalledWith(expect.objectContaining({ data: [expect.objectContaining({
      filePath: path, thumbnailPath: null, thumbnailSize: null,
    })] }));
    expect(mocks.storageRemove).toHaveBeenCalledWith([`${path}.thumb`]);
  });
  it("rejects attempts to discard a finalized photo's companion as an original", async () => {
    expect(await discardUploadsCommand({ ...discardInput, uploads: [{ path: `${path}.thumb`, photoType: PhotoType.AFTER_DELIVERY }] }))
      .toMatchObject({ success: false });
    expect(mocks.storageRemove).not.toHaveBeenCalled();
  });
  it("discards both temporary objects while holding the original path lock", async () => {
    await discardUploadsCommand(discardInput);
    expect(mocks.storageRemove).toHaveBeenCalledWith([path, `${path}.thumb`]);
  });

  it("persists the verified companion alongside the original", async () => {
    mocks.storageInfo.mockResolvedValueOnce({ data: { size: 100, contentType: "image/jpeg" }, error: null })
      .mockResolvedValueOnce({ data: { size: 20, contentType: "image/jpeg" }, error: null });
    expect(await finalizeUploadsCommand({ ...finalizeInput, uploads: [{ ...finalizeInput.uploads[0], thumbnail: { mimeType: "image/jpeg", sizeBytes: 20 } }] }))
      .toMatchObject({ success: true });
    expect(mocks.photoCreateMany).toHaveBeenCalledWith(expect.objectContaining({ data: [expect.objectContaining({
      filePath: path, fileSize: 100, thumbnailPath: `${path}.thumb`, thumbnailSize: 20,
    })] }));
  });
  it("deletes the companion when deleting an authorized photo", async () => {
    mocks.storageInfo.mockResolvedValue({ data: null, error: { statusCode: "404", message: "Not found" } });
    mocks.photoFindUnique.mockResolvedValueOnce({ orderId: order.id }).mockResolvedValueOnce({
      id: 4, orderId: order.id, photoType: PhotoType.AFTER_DELIVERY,
      uploadedById: actor.id, filePath: path, thumbnailPath: `${path}.thumb`,
    });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: true });
    expect(mocks.storageRemove).toHaveBeenCalledWith([path, `${path}.thumb`]);
  });

  it("finalizes original and thumbnail using the installed SDK info response contract", async () => {
    const storageFetch = vi.fn(async (input: RequestInfo | URL) => {
      const isThumbnail = String(input).endsWith(".thumb");
      return new Response(JSON.stringify({
        id: isThumbnail ? "thumbnail-id" : "original-id",
        version: "storage-version",
        name: isThumbnail ? `${path}.thumb` : path,
        bucket_id: "photos",
        created_at: "2026-09-14T00:00:00Z",
        size: isThumbnail ? 20 : 100,
        content_type: "image/jpeg",
        metadata: null,
      }), { headers: { "Content-Type": "application/json" } });
    });
    const client = createClient("https://storage-contract.test", "test-key", {
      global: { fetch: storageFetch },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    mocks.storageInfo.mockImplementation((key: string) => client.storage.from("photos").info(key));

    const result = await finalizeUploadsCommand({ ...finalizeInput, uploads: [{
      ...finalizeInput.uploads[0], thumbnail: { mimeType: "image/jpeg", sizeBytes: 20 },
    }] });

    expect(result).toMatchObject({ success: true });
    expect(storageFetch).toHaveBeenCalledTimes(2);
    expect(mocks.photoCreateMany).toHaveBeenCalledWith(expect.objectContaining({ data: [expect.objectContaining({
      fileSize: 100, thumbnailPath: `${path}.thumb`, thumbnailSize: 20,
    })] }));
  });

  it.each([
    { size: 101, contentType: "image/jpeg" },
    { size: 100, contentType: "image/png" },
    { contentType: "image/jpeg" },
    { size: 100 },
    { metadata: { size: 100, mimetype: "image/jpeg" } },
  ])("rejects mismatched or missing authoritative original attributes: %j", async (data) => {
    mocks.storageInfo.mockResolvedValue({ data, error: null });
    expect(await finalizeUploadsCommand(finalizeInput)).toMatchObject({
      success: false, error: { code: "INVALID_UPLOAD" },
    });
    expect(mocks.photoCreateMany).not.toHaveBeenCalled();
  });

  it.each([
    { size: 21, contentType: "image/jpeg" },
    { size: 20, contentType: "image/png" },
    { contentType: "image/jpeg" },
    { size: 20 },
    { metadata: { size: 20, mimetype: "image/jpeg" } },
  ])("omits an invalid optional thumbnail while preserving the original: %j", async (data) => {
    mocks.photoFindMany.mockResolvedValue([{ filePath: path, thumbnailPath: null }]);
    mocks.storageInfo.mockResolvedValueOnce({ data: { size: 100, contentType: "image/jpeg" }, error: null })
      .mockResolvedValueOnce({ data, error: null });
    expect(await finalizeUploadsCommand({ ...finalizeInput, uploads: [{
      ...finalizeInput.uploads[0], thumbnail: { mimeType: "image/jpeg", sizeBytes: 20 },
    }] })).toMatchObject({ success: true });
    expect(mocks.photoCreateMany).toHaveBeenCalledWith(expect.objectContaining({ data: [expect.objectContaining({
      filePath: path, thumbnailPath: null,
    })] }));
  });

  it("never deletes the companion retained by a previous successful finalize", async () => {
    mocks.photoFindMany.mockResolvedValue([{ filePath: path, thumbnailPath: `${path}.thumb` }]);
    await discardUploadsCommand(discardInput);
    expect(mocks.storageRemove).not.toHaveBeenCalled();
  });

  it("does not create another upload audit entry when the same paths are finalized again", async () => {
    mocks.photoCreateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await finalizeUploadsCommand(finalizeInput)).toMatchObject({ success: true });
    expect(await finalizeUploadsCommand(finalizeInput)).toMatchObject({ success: true });
    expect(mocks.logCreate).toHaveBeenCalledOnce();
  });

  it("preserves successful evidence when optional thumbnail lookup and cleanup fail", async () => {
    mocks.storageInfo.mockResolvedValueOnce({ data: { size: 100, contentType: "image/jpeg" }, error: null })
      .mockRejectedValueOnce(new Error("offline"));
    mocks.photoFindMany.mockResolvedValue([{ filePath: path, thumbnailPath: null }]);
    mocks.storageRemove.mockRejectedValueOnce(new Error("offline"));
    expect(await finalizeUploadsCommand({ ...finalizeInput, uploads: [{ ...finalizeInput.uploads[0],
      thumbnail: { mimeType: "image/jpeg", sizeBytes: 20 },
    }] })).toMatchObject({ success: true });
  });

});
