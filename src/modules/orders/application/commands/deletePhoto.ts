import "server-only";

import { OrderStatus, PaymentStatus, PhotoType } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { canActorAccessOrder, hasPermission, requireActor } from "@/modules/authz";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { PERMISSIONS } from "@/permissions/registry";
import { orderErrors } from "../../domain/types";

const DeletePhotoSchema = z.object({ photoId: z.number().int().positive() });

function storagePathFromStoredValue(filePath: string): string | null {
  if (!/^https?:\/\//i.test(filePath)) return filePath;
  const marker = "/photos/";
  const markerIndex = filePath.indexOf(marker);
  return markerIndex >= 0 ? decodeURIComponent(filePath.slice(markerIndex + marker.length).split("?")[0]) : null;
}

export async function deletePhotoCommand(input: unknown) {
  const { photoId } = DeletePhotoSchema.parse(input);
  const actor = await requireActor();

  const result = await prisma.$transaction(async (tx) => {
    const photo = await tx.deliveryPhoto.findUnique({ where: { id: photoId }, include: { order: true } });
    if (!photo || photo.order.deletedAt) throw orderErrors.photoNotFound();
    if (!canActorAccessOrder(actor, photo.order)) throw orderErrors.forbidden();
    if (photo.uploadedById !== actor.id && !hasPermission(actor, PERMISSIONS.ORDER.DELETE)) {
      throw orderErrors.forbidden();
    }
    if (photo.order.orderStatus === OrderStatus.DELIVERED && photo.photoType !== PhotoType.CONFIRM_RECEIPT_PAYMENT) {
      throw orderErrors.photoLocked();
    }
    if (
      photo.photoType === PhotoType.CONFIRM_RECEIPT_PAYMENT &&
      (photo.order.paymentStatus === PaymentStatus.AWAIT_APPROVAL || photo.order.paymentStatus === PaymentStatus.PAID)
    ) {
      const count = await tx.deliveryPhoto.count({
        where: { orderId: photo.orderId, photoType: PhotoType.CONFIRM_RECEIPT_PAYMENT },
      });
      if (count <= 1) throw orderErrors.paymentEvidenceRequired();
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
    return { orderId: photo.orderId, filePath: photo.filePath };
  });

  const storagePath = storagePathFromStoredValue(result.filePath);
  if (storagePath) {
    const { error } = await supabaseAdmin.storage.from("photos").remove([storagePath]);
    if (error) logger.error("Storage cleanup failed after photo deletion", { photoId, storagePath, error: error.message });
  }
  revalidatePath("/orders");
  revalidatePath(`/orders/${result.orderId}`);
  return { success: true as const };
}
