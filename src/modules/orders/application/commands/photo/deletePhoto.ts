import "server-only";

import { OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { canActorAccessOrder, hasPermission, requireActor } from "@/modules/authz";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { PERMISSIONS } from "@/permissions/registry";
import { orderErrors, orderResult } from "@/modules/orders/domain/types";
import { runOrderOperation } from "../../runOrderOperation";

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
    const photo = await tx.deliveryPhoto.findUnique({ where: { id: photoId }, include: { order: true } });
    if (!photo) return orderResult.failure(orderErrors.photoNotFound());
    if (!canActorAccessOrder(actor, photo.order)) return orderResult.failure(orderErrors.forbidden());
    if (photo.uploadedById !== actor.id && !hasPermission(actor, PERMISSIONS.ORDER.DELETE)) {
      return orderResult.failure(orderErrors.forbidden());
    }
    if (photo.order.orderStatus === OrderStatus.DELIVERED && photo.photoType !== PhotoType.CONFIRM_RECEIPT_PAYMENT) {
      return orderResult.failure(orderErrors.photoLocked());
    }
    if (
      photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT &&
      (photo.order.paymentStatus === PaymentStatus.AWAIT_APPROVAL || photo.order.paymentStatus === PaymentStatus.PAID)
    ) {
      const count = await tx.deliveryPhoto.count({
        where: { orderId: photo.orderId, photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT },
      });
      if (count <= 1) return orderResult.failure(orderErrors.paymentEvidenceRequired());
    }

    await tx.deliveryPhoto.delete({ where: { id: photo.id } });
    await tx.orderStatusLog.create({
      data: {
        orderId: photo.orderId,
        fromStatus: photo.order.orderStatus,
        toStatus: photo.order.orderStatus,
        fromPayment: photo.order.paymentStatus,
        toPayment: photo.order.paymentStatus,
        note: `Đã xóa ảnh minh chứng ${photo.photoType}`,
        changedById: actor.id,
      },
    });
    return orderResult.success({ orderId: photo.orderId, filePath: photo.filePath });
  });
    if (!result.success) return result;

    const storagePath = storagePathFromStoredValue(result.data.filePath);
  if (storagePath) {
    const { error } = await supabaseAdmin.storage.from("photos").remove([storagePath]);
    if (error) logger.error("Storage cleanup failed after photo deletion", { photoId, storagePath, error: error.message });
  }
  revalidatePath("/orders");
    revalidatePath(`/orders/${result.data.orderId}`);
    return orderResult.success({}, "Xóa ảnh minh chứng thành công.");
  });
}
