import "server-only";

import { PaymentStatus, PhotoType, TypeNotification } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireActor } from "@/modules/authz";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { buildOrderPaymentEvent } from "@/modules/notifications/events/orderLifecycleEvents";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { orderErrors, orderResult } from "../../../domain/types";
import { publishCommittedOrderMutation } from "../mutationSupport";
import { checkPhotoMutationAllowed } from "./photoAuthorization";
import { MAX_FILE_SIZE_BYTES, UploadMetaSchema } from "./validateUpload";
import { runOrderOperation } from "../../runOrderOperation";
import { lockOrderForMutation } from "../orderMutationConcurrency";
import { lockPhotoUploadPaths } from "./photoUploadConcurrency";
import { photoThumbnailPath } from "../../../photoPolicy";
import { discardUploadsCommand } from "./discardUploads";

const FinalizedUploadSchema = UploadMetaSchema.pick({
  mimeType: true,
  sizeBytes: true,
  photoType: true,
  thumbnail: true,
}).extend({
  path: z.string().min(1).max(500),
});

const FinalizeUploadsSchema = z.object({
  orderId: z.number().int().positive(),
  uploads: z.array(FinalizedUploadSchema).min(1).max(10),
  submitPaymentForApproval: z.boolean().optional().default(false),
  version: z.number().int().nonnegative().optional(),
});

export async function finalizeUploadsCommand(input: unknown) {
  return runOrderOperation("order.finalizeUploads", async () => {
    const parsed = FinalizeUploadsSchema.safeParse(input);
    if (!parsed.success) return orderResult.failure(orderErrors.invalidUpload());
    const data = parsed.data;
    const actor = await requireActor();
    for (const upload of data.uploads) {
    const expectedPrefix = `orders/${data.orderId}/${upload.photoType}/${actor.id}-`;
    if (!upload.path.startsWith(expectedPrefix) || upload.path.includes("..") || upload.path.endsWith(".thumb")) {
      return orderResult.failure(orderErrors.invalidUpload());
    }
  }

  if (data.submitPaymentForApproval) {
    if (data.version === undefined) return orderResult.failure(orderErrors.versionConflict());
    if (data.uploads.some((upload) => upload.photoType !== PhotoType.CONFIRM_RECEIPT_PAYMENT)) {
      return orderResult.failure(orderErrors.paymentProofRequired());
    }
  }

    const missingThumbnails: Array<{ path: string; photoType: PhotoType }> = [];
    const committedResult = await prisma.$transaction(async (tx) => {
    const current = await lockOrderForMutation(tx, data.orderId);
    if (!current) return orderResult.failure(orderErrors.notFound());
    await lockPhotoUploadPaths(tx, data.uploads.map(({ path }) => path));

    const needsActiveCase = data.uploads.some((upload) => upload.photoType === PhotoType.WAREHOUSE_RECEIPT);
    const activeCase = needsActiveCase
      ? await tx.orderProductionCase.findFirst({ where: { orderId: current.id, closedAt: null } })
      : null;
    for (const upload of data.uploads) {
      const authorization = checkPhotoMutationAllowed(actor, current, upload.photoType as PhotoType, activeCase);
      if (!authorization.success) return authorization;
    }

    // Verify while holding both the order row and per-path locks. Otherwise a
    // concurrent discard may delete an object after verification but before the
    // proof row is committed.
    const objectResults = await Promise.all(data.uploads.map(async (upload) => ({
      upload,
      result: await supabaseAdmin.storage.from("photos").info(upload.path),
    })));
    const verifiedUploads: Array<(typeof data.uploads)[number]> = [];
    for (const { upload, result: { data: objectInfo, error } } of objectResults) {
      if (error || !objectInfo) return orderResult.failure(orderErrors.uploadNotFound());
      // info() exposes authoritative attributes at the top level. metadata is
      // custom object metadata, not the storage attributes returned by list().
      const actualSize = objectInfo.size;
      const actualMime = objectInfo.contentType?.toLowerCase();
      if (actualSize === undefined || !Number.isSafeInteger(actualSize) ||
          actualSize <= 0 || actualSize > MAX_FILE_SIZE_BYTES ||
          actualSize !== upload.sizeBytes || actualMime !== upload.mimeType.toLowerCase()) {
        return orderResult.failure(orderErrors.invalidUpload());
      }
      let thumbnail: typeof upload.thumbnail;
      if (upload.thumbnail) {
        try {
          const thumb = await supabaseAdmin.storage.from("photos").info(photoThumbnailPath(upload.path));
          if (!thumb.error && thumb.data?.size === upload.thumbnail.sizeBytes &&
              thumb.data.contentType?.toLowerCase() === upload.thumbnail.mimeType) {
            thumbnail = upload.thumbnail;
          }
        } catch {
          // Optional preview failures must not reject verified business evidence.
        }
        if (!thumbnail) missingThumbnails.push({ path: upload.path, photoType: upload.photoType });
      }
      verifiedUploads.push({ ...upload, thumbnail, sizeBytes: actualSize, mimeType: upload.mimeType });
    }

    let nextVersion = current.version;
    let shouldNotifyPayment = false;
    if (data.submitPaymentForApproval && current.paymentStatus !== PaymentStatus.AWAIT_APPROVAL) {
      if (
        current.paymentStatus !== PaymentStatus.NOT_CONFIRMED &&
        current.paymentStatus !== PaymentStatus.PAY_LATER &&
        current.paymentStatus !== PaymentStatus.DEBT
      ) {
        return orderResult.failure(orderErrors.invalidPaymentTransition());
      }
      const update = await tx.order.updateMany({
        where: { id: current.id, version: data.version },
        data: { paymentStatus: PaymentStatus.AWAIT_APPROVAL, version: { increment: 1 } },
      });
      if (update.count === 0) return orderResult.failure(orderErrors.versionConflict());
      nextVersion = current.version + 1;
      shouldNotifyPayment = true;
    }

    const createdPhotos = await tx.deliveryPhoto.createMany({
      data: verifiedUploads.map((upload) => ({
        orderId: current.id,
        photoType: upload.photoType as PhotoType,
        filePath: upload.path,
        fileSize: upload.sizeBytes,
        thumbnailPath: upload.thumbnail ? photoThumbnailPath(upload.path) : null,
        thumbnailSize: upload.thumbnail?.sizeBytes ?? null,
        mimeType: upload.mimeType,
        uploadedById: actor.id,
      })),
      skipDuplicates: true,
    });

    if (!data.submitPaymentForApproval) {
      if (createdPhotos.count > 0) await tx.orderStatusLog.create({
        data: {
          orderId: current.id,
          fromStatus: current.orderStatus,
          toStatus: current.orderStatus,
          fromPayment: current.paymentStatus,
          toPayment: current.paymentStatus,
          note: `Đã tải ${createdPhotos.count} ảnh minh chứng`,
          changedById: actor.id,
        },
      });
      return orderResult.success({ version: current.version, mutation: null });
    }

    if (current.paymentStatus === PaymentStatus.AWAIT_APPROVAL) {
      return orderResult.success({ version: current.version, mutation: null });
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
    if (!shouldNotifyPayment) {
      return orderResult.success({ version: nextVersion, mutation: null });
    }
    return orderResult.success({
      version: nextVersion,
      mutation: {
        orderId: current.id,
        orderCode: current.orderCode,
        createdById: current.createdById,
        logId: log.id,
        typeNotification: TypeNotification.UPDATE_PAYMENT_STATUS,
        recipients: notificationBatch.recipients,
        pushDeliveryIds: notificationBatch.pushDeliveryIds,
        version: nextVersion,
      },
    });
  }, { maxWait: 5_000, timeout: 15_000 });

    if (!committedResult.success) return committedResult;
    const committed = committedResult.data;
    if (committed.mutation) publishCommittedOrderMutation(actor, committed.mutation);
    revalidatePath("/orders");
    revalidatePath(`/orders/${data.orderId}`);
    revalidatePath(`/orders/${data.orderId}/edit`);
    if (missingThumbnails.length) {
      // Recheck persisted membership under the usual locks. Never delete an
      // original or a companion retained by a concurrent successful finalize.
      await discardUploadsCommand({ orderId: data.orderId, uploads: missingThumbnails }).catch(() => undefined);
    }
    return orderResult.success(
      { version: committed.version },
      data.submitPaymentForApproval
        ? "Đã tải ảnh và gửi thanh toán chờ duyệt."
        : "Tải ảnh minh chứng thành công.",
    );
  });
}
