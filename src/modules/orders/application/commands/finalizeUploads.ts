import "server-only";

import { PaymentStatus, PhotoType, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { buildOrderPaymentEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors } from "../../domain/types";
import { publishCommittedOrderMutation } from "./mutationSupport";
import { assertPhotoMutationAllowed } from "./photoAuthorization";
import { UploadMetaSchema } from "./validateUpload";

const FinalizedUploadSchema = UploadMetaSchema.pick({
  mimeType: true,
  sizeBytes: true,
  photoType: true,
}).extend({
  path: z.string().min(1).max(500),
});

const FinalizeUploadsSchema = z.object({
  orderId: z.number().int().positive(),
  uploads: z.array(FinalizedUploadSchema).min(1).max(10),
  submitPaymentForApproval: z.boolean().optional().default(false),
  version: z.number().int().nonnegative().optional(),
});

interface StorageMetadata {
  size?: number;
  mimetype?: string;
}

export async function finalizeUploadsCommand(input: unknown) {
  const data = FinalizeUploadsSchema.parse(input);
  const actor = await requireActor();
  const order = await prisma.order.findFirst({ where: { id: data.orderId, deletedAt: null } });
  if (!order) throw orderErrors.notFound();

  for (const upload of data.uploads) {
    assertPhotoMutationAllowed(actor, order, upload.photoType as PhotoType);
    const expectedPrefix = `orders/${order.id}/${upload.photoType}/${actor.id}-`;
    if (!upload.path.startsWith(expectedPrefix) || upload.path.includes("..")) {
      throw orderErrors.invalidUpload();
    }
  }

  const verifiedUploads = await Promise.all(data.uploads.map(async (upload) => {
    const { data: objectInfo, error } = await supabaseAdmin.storage.from("photos").info(upload.path);
    if (error || !objectInfo) throw orderErrors.uploadNotFound();

    const metadata = (objectInfo.metadata ?? {}) as StorageMetadata;
    const actualSize = Number(metadata.size ?? upload.sizeBytes);
    const actualMime = String(metadata.mimetype ?? upload.mimeType).toLowerCase();
    if (actualSize <= 0 || actualSize > 10 * 1024 * 1024) throw orderErrors.invalidUpload();
    if (actualSize !== upload.sizeBytes) throw orderErrors.invalidUpload();
    if (actualMime && actualMime !== upload.mimeType.toLowerCase()) throw orderErrors.invalidUpload();

    return {
      ...upload,
      sizeBytes: actualSize,
      mimeType: actualMime || upload.mimeType,
    };
  }));

  if (data.submitPaymentForApproval) {
    if (data.version === undefined) throw orderErrors.versionConflict();
    if (verifiedUploads.some((upload) => upload.photoType !== PhotoType.CONFIRM_RECEIPT_PAYMENT)) {
      throw orderErrors.paymentProofRequired();
    }
  }

  const committed = await prisma.$transaction(async (tx) => {
    const current = await tx.order.findFirst({ where: { id: data.orderId, deletedAt: null } });
    if (!current) throw orderErrors.notFound();
    for (const upload of verifiedUploads) {
      assertPhotoMutationAllowed(actor, current, upload.photoType as PhotoType);
    }

    await tx.deliveryPhoto.createMany({
      data: verifiedUploads.map((upload) => ({
        orderId: current.id,
        photoType: upload.photoType as PhotoType,
        filePath: upload.path,
        fileSize: upload.sizeBytes,
        mimeType: upload.mimeType,
        uploadedById: actor.id,
      })),
      skipDuplicates: true,
    });

    if (!data.submitPaymentForApproval) {
      await tx.orderStatusLog.create({
        data: {
          orderId: current.id,
          fromStatus: current.orderStatus,
          toStatus: current.orderStatus,
          fromPayment: current.paymentStatus,
          toPayment: current.paymentStatus,
          note: `Đã tải ${verifiedUploads.length} ảnh minh chứng`,
          changedById: actor.id,
        },
      });
      return { version: current.version, mutation: null };
    }

    if (current.paymentStatus === PaymentStatus.AWAIT_APPROVAL) {
      return { version: current.version, mutation: null };
    }
    if (
      current.paymentStatus !== PaymentStatus.NOT_CONFIRMED &&
      current.paymentStatus !== PaymentStatus.PAY_LATER &&
      current.paymentStatus !== PaymentStatus.DEBT
    ) {
      throw orderErrors.invalidPaymentTransition();
    }

    const update = await tx.order.updateMany({
      where: { id: current.id, version: data.version, deletedAt: null },
      data: { paymentStatus: PaymentStatus.AWAIT_APPROVAL, version: { increment: 1 } },
    });
    if (update.count === 0) {
      throw orderErrors.versionConflict();
    }

    const log = await tx.orderStatusLog.create({
      data: {
        orderId: current.id,
        fromStatus: current.orderStatus,
        toStatus: current.orderStatus,
        fromPayment: current.paymentStatus,
        toPayment: PaymentStatus.AWAIT_APPROVAL,
        note: "Đã tải chứng từ và gửi thanh toán chờ duyệt",
        changedById: actor.id,
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
      },
      select: { id: true },
    });
    const event = buildOrderPaymentEvent({
      orderId: current.id,
      orderCode: current.orderCode,
      orderCreatorId: current.createdById,
      currentDeliveryPersonId: current.deliveryPersonId,
      actor: { id: actor.id, name: actor.name },
      logId: log.id,
      toStatus: current.orderStatus,
      toPayment: PaymentStatus.AWAIT_APPROVAL,
    });
    const notificationBatch = await prepareOrderNotifications(tx, [event]);
    return {
      version: current.version + 1,
      mutation: {
        orderId: current.id,
        orderCode: current.orderCode,
        createdById: current.createdById,
        logId: log.id,
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: current.version + 1,
      },
    };
  });

  if (committed.mutation) publishCommittedOrderMutation(actor, committed.mutation);
  revalidatePath("/orders");
  revalidatePath(`/orders/${data.orderId}`);
  return { success: true as const, version: committed.version };
}
