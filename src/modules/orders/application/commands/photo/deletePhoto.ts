import "server-only";

import { OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { normalizeStoragePath, removeStorageObjectsVerified } from "@/infrastructure/storageObjects";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { createSupabaseAdminWithSignal } from "@/lib/supabaseServer";
import { orderErrors, orderResult } from "@/modules/orders/domain/types";
import { runOrderOperation } from "../../runOrderOperation";
import { lockOrderForMutation } from "../orderMutationConcurrency";

const DeletePhotoSchema = z.object({ photoId: z.number().int().positive() });

export async function deletePhotoCommand(input: unknown) {
  return runOrderOperation("order.deletePhoto", async () => {
    const parsed = DeletePhotoSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
    const { photoId } = parsed.data;
    const actor = await requireActor();

    let storageAttempted = false;
    let storageConfirmed = false;
    const result = await prisma.$transaction(async (tx) => {
      const candidate = await tx.deliveryPhoto.findUnique({ where: { id: photoId }, select: { orderId: true } });
      if (!candidate) return orderResult.failure(orderErrors.photoNotFound());
      // Keep the current order/authorization and payment-evidence count locked
      // until deletion finishes, including concurrent deletes of the last proof.
      const lockedOrder = await lockOrderForMutation(tx, candidate.orderId);
      if (!lockedOrder) return orderResult.failure(orderErrors.photoNotFound());
      const photo = await tx.deliveryPhoto.findUnique({ where: { id: photoId } });
      if (!photo || photo.orderId !== lockedOrder.id) {
        return orderResult.failure(orderErrors.photoNotFound());
      }
      const paymentEvidenceCount = photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT
        ? await tx.deliveryPhoto.count({ where: { orderId: photo.orderId, photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT } })
        : 0;
      const authorization = authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.PHOTO_DELETE, {
        ...lockedOrder,
        uploadedById: photo.uploadedById,
        photoKind: photo.photoType,
        paymentEvidenceCount,
      });
      if (!authorization.allowed) {
        return orderResult.failure(orderErrors.forbidden());
      }
      const canOverridePhotoLock = () =>
        authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.DELIVERY_DISPATCH_NOTE_UPDATE, lockedOrder).allowed;
      if (
        photo.photoType === PhotoType.WAREHOUSE_RECEIPT &&
        lockedOrder.orderStatus !== OrderStatus.PULLING &&
        !canOverridePhotoLock()
      ) {
        return orderResult.failure(orderErrors.photoLocked());
      }
      if (
        lockedOrder.orderStatus === OrderStatus.DELIVERED &&
        photo.photoType !== PhotoType.CONFIRM_RECEIPT_PAYMENT &&
        !canOverridePhotoLock()
      ) {
        return orderResult.failure(orderErrors.photoLocked());
      }
      if (
        photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT &&
        (lockedOrder.paymentStatus === PaymentStatus.AWAIT_APPROVAL || lockedOrder.paymentStatus === PaymentStatus.PAID)
      ) {
        if (paymentEvidenceCount <= 1) return orderResult.failure(orderErrors.paymentEvidenceRequired());
      }

      // Retain the durable paths if Storage fails or only deletes one companion.
      // Retrying can finish the remaining object and verify already-missing ones.
      try {
        const paths = [...new Set([photo.filePath, ...(photo.thumbnailPath ? [photo.thumbnailPath] : [])]
          .map((path) => normalizeStoragePath("photos", path, process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")))];
        storageAttempted = true;
        await removeStorageObjectsVerified(
          createSupabaseAdminWithSignal(AbortSignal.timeout(8_000)).storage.from("photos"), paths,
        );
        storageConfirmed = true;
      } catch (error) {
        logger.error("Photo storage deletion not confirmed", {
          photoId,
          errorType: error instanceof Error ? error.name : "UnknownError",
        });
        throw orderErrors.photoDeletionUnconfirmed();
      }

      await tx.deliveryPhoto.delete({ where: { id: photo.id } });
      await tx.orderStatusLog.create({
        data: {
          orderId: photo.orderId,
          fromStatus: lockedOrder.orderStatus,
          toStatus: lockedOrder.orderStatus,
          fromPayment: lockedOrder.paymentStatus,
          toPayment: lockedOrder.paymentStatus,
          note: `Đã xóa ảnh minh chứng ${photo.photoType}`,
          changedById: actor.id,
        },
      });
      return orderResult.success({ orderId: photo.orderId });
    }, { maxWait: 5_000, timeout: 15_000 }).catch((error: unknown) => {
      // Storage is not rolled back with PostgreSQL. Never claim the files are
      // intact or the whole operation succeeded when the DB commit is uncertain.
      if (storageConfirmed) {
        logger.error("Photo database deletion not confirmed after storage removal", { photoId });
        throw orderErrors.photoDeletionSyncFailed();
      }
      if (storageAttempted) throw orderErrors.photoDeletionUnconfirmed();
      throw error;
    });
    if (!result.success) return result;
    // Confirm committed state through a new read, outside the write transaction.
    try {
      const remaining = await prisma.deliveryPhoto.findUnique({ where: { id: photoId }, select: { id: true } });
      if (remaining) throw orderErrors.photoDeletionSyncFailed();
    } catch {
      return orderResult.failure(orderErrors.photoDeletionSyncFailed());
    }
    revalidatePath("/orders");
    revalidatePath(`/orders/${result.data.orderId}`);
    revalidatePath(`/orders/${result.data.orderId}/edit`);
    return orderResult.success({}, "Xóa ảnh minh chứng thành công.");
  });
}
