import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  requireActor: vi.fn(),
  authorize: vi.fn(),
  lockOrder: vi.fn(),
  photoFindUnique: vi.fn(),
  committedPhoto: vi.fn(),
  photoCount: vi.fn(),
  photoDelete: vi.fn(),
  logCreate: vi.fn(),
  storageRemove: vi.fn(),
  storageInfo: vi.fn(),
  clientWithSignal: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: mocks.transaction,
  deliveryPhoto: { findUnique: mocks.committedPhoto },
} }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/modules/authz", () => ({ requireActor: mocks.requireActor, hasPermission: (actor: { permissions: string[] }, permission: string) => actor.permissions.includes(permission) }));
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({ authorizeBusinessAction: mocks.authorize }));
vi.mock("../orderMutationConcurrency", () => ({ lockOrderForMutation: mocks.lockOrder }));
vi.mock("@/lib/supabaseServer", () => ({ createSupabaseAdminWithSignal: mocks.clientWithSignal }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { deletePhotoCommand } from "./deletePhoto";

const path = "orders/10/AFTER_DELIVERY/7-proof.jpg";
const thumb = `${path}.thumb`;
const order = { id: 10, orderStatus: OrderStatus.DELIVERING, paymentStatus: PaymentStatus.CASH };
const photo = { id: 4, orderId: 10, uploadedById: 7, photoType: PhotoType.AFTER_DELIVERY,
  filePath: path, thumbnailPath: thumb };
const tx = {
  deliveryPhoto: { findUnique: mocks.photoFindUnique, count: mocks.photoCount, delete: mocks.photoDelete },
  orderStatusLog: { create: mocks.logCreate },
};

describe("truthful interactive photo deletion", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    mocks.requireActor.mockResolvedValue({ id: 7 });
    mocks.authorize.mockReturnValue({ allowed: true });
    mocks.lockOrder.mockResolvedValue(order);
    mocks.photoFindUnique.mockResolvedValue(photo);
    mocks.committedPhoto.mockResolvedValue(null);
    mocks.photoCount.mockResolvedValue(2);
    mocks.photoDelete.mockResolvedValue(photo);
    mocks.logCreate.mockResolvedValue({ id: 1 });
    mocks.transaction.mockImplementation(async (callback) => callback(tx));
    mocks.clientWithSignal.mockReturnValue({ storage: { from: () => ({
      remove: mocks.storageRemove, info: mocks.storageInfo,
    }) } });
    mocks.storageRemove.mockImplementation(async (paths: string[]) => ({
      data: paths.map((name) => ({ name })), error: null,
    }));
    mocks.storageInfo.mockResolvedValue({ data: null, error: { statusCode: "404", message: "Not found" } });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("normalizes both legacy URLs and verifies Storage before deleting the DB row or writing success history", async () => {
    const sequence: string[] = [];
    mocks.photoFindUnique.mockResolvedValue({ ...photo,
      filePath: `https://project.supabase.co/storage/v1/object/public/photos/${path}`,
      thumbnailPath: `https://project.supabase.co/storage/v1/object/sign/photos/${thumb}?token=old`,
    });
    mocks.storageRemove.mockImplementation(async (paths: string[]) => {
      sequence.push("storage");
      return { data: paths.map((name) => ({ name })), error: null };
    });
    mocks.photoDelete.mockImplementation(async () => { sequence.push("delete-row"); return photo; });
    mocks.logCreate.mockImplementation(async () => { sequence.push("history"); return { id: 1 }; });
    mocks.transaction.mockImplementation(async (callback) => {
      const result = await callback(tx); sequence.push("commit"); return result;
    });

    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: true });
    expect(mocks.storageRemove).toHaveBeenCalledWith([path, thumb]);
    expect(mocks.clientWithSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(sequence).toEqual(["storage", "delete-row", "history", "commit"]);
    expect(mocks.storageInfo.mock.calls).toEqual([[path], [thumb]]);
    expect(mocks.committedPhoto).toHaveBeenCalledWith({ where: { id: 4 }, select: { id: true } });
    expect(mocks.revalidate).toHaveBeenCalledWith("/orders/10");
  });

  it("retains the DB row and shows a failure if an empty deletion response leaves the file present", async () => {
    mocks.storageRemove.mockResolvedValue({ data: [], error: null });
    mocks.storageInfo.mockResolvedValue({ data: { size: 100 }, error: null });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({
      success: false, error: { code: "PHOTO_DELETION_UNCONFIRMED" },
    });
    expect(mocks.storageInfo).toHaveBeenCalledWith(path);
    expect(mocks.photoDelete).not.toHaveBeenCalled();
    expect(mocks.logCreate).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each([403, 500])("does not report success or lose the paths when Storage returns %i", async (status) => {
    mocks.storageRemove.mockResolvedValue({ data: null, error: { status, message: "Storage failed" } });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({
      success: false, error: { code: "PHOTO_DELETION_UNCONFIRMED" },
    });
    expect(mocks.photoDelete).not.toHaveBeenCalled();
    expect(mocks.logCreate).not.toHaveBeenCalled();
  });

  it("reports an interrupted Storage request as unconfirmed and retains the paths", async () => {
    mocks.storageRemove.mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({
      success: false, error: { code: "PHOTO_DELETION_UNCONFIRMED" },
    });
    expect(mocks.photoDelete).not.toHaveBeenCalled();
  });

  it("allows a retry to finish when both files are already confirmed missing", async () => {
    mocks.storageRemove.mockResolvedValue({ data: [], error: null });
    mocks.storageInfo.mockResolvedValue({ data: null, error: { statusCode: "404", message: "Not found" } });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: true });
    expect(mocks.storageInfo.mock.calls).toEqual([[path], [thumb]]);
    expect(mocks.photoDelete).toHaveBeenCalledWith({ where: { id: 4 } });
  });

  it("retains a partially deleted pair and retries the original and thumbnail idempotently", async () => {
    mocks.storageRemove.mockResolvedValueOnce({ data: [{ name: path }], error: null });
    mocks.storageInfo.mockImplementation(async (key: string) => key === thumb
      ? { data: { size: 10 }, error: null }
      : { data: null, error: { statusCode: "404", message: "Not found" } });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: false });
    expect(mocks.photoDelete).not.toHaveBeenCalled();
    expect(mocks.storageInfo).toHaveBeenCalledWith(thumb);

    mocks.storageRemove.mockResolvedValueOnce({ data: [{ name: thumb }], error: null });
    mocks.storageInfo.mockResolvedValue({ data: null, error: { statusCode: "404", message: "Not found" } });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: true });
    expect(mocks.storageRemove.mock.calls).toEqual([[[path, thumb]], [[path, thumb]]]);
    expect(mocks.photoDelete).toHaveBeenCalledTimes(1);
  });

  it("does not treat a metadata outage as proof that an unacknowledged thumbnail is missing", async () => {
    mocks.storageRemove.mockResolvedValue({ data: [{ name: path }], error: null });
    mocks.storageInfo.mockResolvedValue({ data: null, error: { statusCode: "500", message: "Unavailable" } });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: false });
    expect(mocks.photoDelete).not.toHaveBeenCalled();
  });

  it("does not send a deletion or remove the row when the thumbnail URL belongs to another project", async () => {
    mocks.photoFindUnique.mockResolvedValue({ ...photo, thumbnailPath: `https://other.supabase.co/storage/v1/object/public/photos/${thumb}` });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: false });
    expect(mocks.storageRemove).not.toHaveBeenCalled();
    expect(mocks.photoDelete).not.toHaveBeenCalled();
  });

  it("checks authorization before any Storage or database deletion", async () => {
    mocks.authorize.mockReturnValue({ allowed: false });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(mocks.storageRemove).not.toHaveBeenCalled();
    expect(mocks.photoDelete).not.toHaveBeenCalled();
  });

  it("preserves the last required payment proof", async () => {
    mocks.lockOrder.mockResolvedValue({ ...order, paymentStatus: PaymentStatus.PAID });
    mocks.photoFindUnique.mockResolvedValue({ ...photo, photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT });
    mocks.photoCount.mockResolvedValue(1);
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({
      success: false, error: { code: "PAYMENT_EVIDENCE_REQUIRED" },
    });
    expect(mocks.storageRemove).not.toHaveBeenCalled();
    expect(mocks.photoDelete).not.toHaveBeenCalled();
  });

  it("reports the partial result truthfully if Storage succeeds but the DB commit fails", async () => {
    mocks.transaction.mockImplementationOnce(async (callback) => {
      await callback(tx); throw new Error("Commit outcome unknown");
    });
    const result = await deletePhotoCommand({ photoId: 4 });
    expect(result).toMatchObject({ success: false, error: { code: "PHOTO_DELETION_SYNC_FAILED" } });
    expect(mocks.storageRemove).toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("does not report success if the post-commit read still finds the DB row", async () => {
    mocks.committedPhoto.mockResolvedValue({ id: 4 });
    expect(await deletePhotoCommand({ photoId: 4 })).toMatchObject({
      success: false, error: { code: "PHOTO_DELETION_SYNC_FAILED" },
    });
  });
});
