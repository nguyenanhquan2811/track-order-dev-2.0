import "server-only";

import { OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { orderErrors, orderResult } from "@/modules/orders/domain/types";
import { runOrderOperation } from "../../runOrderOperation";
import { lockOrderForMutation } from "../orderMutationConcurrency";

const DeletePhotoSchema = z.object({ photoId: z.number().int().positive() });

function storagePathFromStoredValue(filePath: string): string | null {
  if (!/^https?:\/\//i.test(filePath)) return filePath;
  const marker = "/photos/";
  const markerIndex = filePath.indexOf(marker);
  return markerIndex >= 0 ? decodeURIComponent(filePath.slice(markerIndex + marker.length).split("?")[0]) : null;
}

export async function deletePhotoCommand(input: unknown) {
  return runOrderOperation("order.deletePhoto", async () => {
    const parsed = DeletePhotoSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
    const { photoId } = parsed.data;
    const actor = await requireActor();

    const result = await prisma.$transaction(async (tx) => {
    const candidate = await tx.deliveryPhoto.findUnique({ where: { id: photoId }, select: { orderId: true } });
    if (!candidate) return orderResult.failure(orderErrors.photoNotFound());
    // Serialize photo deletions for one order so the final payment evidence
    // cannot be removed by two concurrent requests that both observed count=2,
    // and re-read the photo/order after the lock so authorization never uses a
    // stale status or assignee snapshot.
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
    if (lockedOrder.orderStatus === OrderStatus.DELIVERED && photo.photoType !== PhotoType.CONFIRM_RECEIPT_PAYMENT) {
      return orderResult.failure(orderErrors.photoLocked());
    }
    if (
      photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT &&
      (lockedOrder.paymentStatus === PaymentStatus.AWAIT_APPROVAL || lockedOrder.paymentStatus === PaymentStatus.PAID)
    ) {
      if (paymentEvidenceCount <= 1) return orderResult.failure(orderErrors.paymentEvidenceRequired());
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
    return orderResult.success({ orderId: photo.orderId, filePath: photo.filePath, thumbnailPath: photo.thumbnailPath });
  });
    if (!result.success) return result;

    const storagePath = storagePathFromStoredValue(result.data.filePath);
  if (storagePath) {
    const { error } = await supabaseAdmin.storage.from("photos").remove([
      storagePath, ...(result.data.thumbnailPath ? [result.data.thumbnailPath] : []),
    ]);
    if (error) logger.error("Storage cleanup failed after photo deletion", { photoId, storagePath, error: error.message });
  }
  revalidatePath("/orders");
    revalidatePath(`/orders/${result.data.orderId}`);
    return orderResult.success({}, "Xóa ảnh minh chứng thành công.");
  });
}
