import "server-only";

import { randomUUID } from "node:crypto";
import { OrderComplaintLogAction, TypeNotification } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { NOTIFICATION_EVENT_CODES } from "@/modules/notifications/catalog";
import { prepareOrderNotifications } from "@/modules/notifications/persistence/prepareNotifications";
import { publishCommittedOrderMutation } from "@/modules/orders/application/commands/mutationSupport";
import { sanitizeFileName } from "@/modules/orders/application/commands/photo/validateUpload";
import { photoThumbnailPath } from "@/modules/orders/photoPolicy";
import { canUpdateComplaintContent } from "../../domain/complaintStateMachine";
import {
  COMPLAINT_PHOTO_MAX_SIZE_BYTES,
  complaintErrors,
  complaintPhotoMetaSchema,
  deleteComplaintPhotoSchema,
  finalizeComplaintPhotosSchema,
  type ComplaintOperationResult,
} from "../../schema";
import { buildComplaintNotificationEvent } from "../events";

export async function issueComplaintPhotoUploadUrlCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ uploadUrl: string; token: string; path: string; thumbnail?: { path: string; token: string } }>> {
  const parsed = complaintPhotoMetaSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message ?? "Thông tin ảnh chưa hợp lệ.");
  }
  const meta = parsed.data;

  try {
    const actor = await requireActor();
    const complaint = await prisma.orderComplaint.findUnique({
      where: { id: meta.complaintId },
      select: {
        id: true,
        status: true,
        order: { select: { createdById: true, deliveryPersonId: true } },
      },
    });
    if (!complaint) return complaintErrors.notFound();

    const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.UPDATE, {
      createdById: complaint.order.createdById,
      deliveryPersonId: complaint.order.deliveryPersonId,
    });
    if (!auth.allowed) return complaintErrors.forbidden();
    if (!canUpdateComplaintContent(complaint.status)) {
      return complaintErrors.invalidTransition("Phiếu khiếu nại đã đóng, không thể tải thêm ảnh.");
    }

    const safeName = sanitizeFileName(meta.fileName);
    const extension = safeName.split(".").pop()?.toLowerCase();
    const ext = extension && ["jpg", "jpeg", "png", "webp", "heic"].includes(extension) ? extension : "jpg";
    const storagePath = `complaints/${meta.complaintId}/${actor.id}-${randomUUID()}.${ext}`;

    const { data, error } = await supabaseAdmin.storage.from("photos").createSignedUploadUrl(storagePath);
    if (error || !data) {
      return complaintErrors.operationFailed("Dịch vụ lưu trữ ảnh tạm thời không khả dụng.");
    }

    let thumbnail: { path: string; token: string } | undefined;
    if (meta.thumbnail) {
      const thumbPath = photoThumbnailPath(storagePath);
      try {
        const result = await supabaseAdmin.storage.from("photos").createSignedUploadUrl(thumbPath);
        if (!result.error && result.data) thumbnail = { path: thumbPath, token: result.data.token };
      } catch {
        // Optional thumbnail failure must not block the original photo upload.
      }
    }

    return {
      success: true,
      data: { uploadUrl: data.signedUrl, token: data.token, path: storagePath, thumbnail },
    };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return error.code === "UNAUTHENTICATED" ? complaintErrors.unauthenticated() : complaintErrors.forbidden();
    }
    return complaintErrors.operationFailed();
  }
}

export async function finalizeComplaintPhotosCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ addedCount: number; version: number }>> {
  const parsed = finalizeComplaintPhotosSchema.safeParse(input);
  if (!parsed.success) {
    return complaintErrors.invalidInput(parsed.error.issues[0]?.message ?? "Thông tin ảnh chưa hợp lệ.");
  }
  const data = parsed.data;

  try {
    const actor = await requireActor();
    for (const upload of data.uploads) {
      const expectedPrefix = `complaints/${data.complaintId}/${actor.id}-`;
      if (!upload.path.startsWith(expectedPrefix) || upload.path.includes("..") || upload.path.endsWith(".thumb")) {
        return complaintErrors.invalidInput("Đường dẫn ảnh tải lên không hợp lệ.");
      }
    }

    const committed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "order_complaints" WHERE id = ${data.complaintId} FOR UPDATE`;
      const complaint = await tx.orderComplaint.findUnique({
        where: { id: data.complaintId },
        include: {
          order: { select: { id: true, orderCode: true, createdById: true, deliveryPersonId: true } },
        },
      });
      if (!complaint) return complaintErrors.notFound();

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.UPDATE, {
        createdById: complaint.order.createdById,
        deliveryPersonId: complaint.order.deliveryPersonId,
      });
      if (!auth.allowed) return complaintErrors.forbidden();
      if (!canUpdateComplaintContent(complaint.status)) {
        return complaintErrors.invalidTransition("Phiếu khiếu nại đã đóng, không thể tải thêm ảnh.");
      }

      const objectResults = await Promise.all(data.uploads.map(async (upload) => ({
        upload,
        result: await supabaseAdmin.storage.from("photos").info(upload.path),
      })));
      const verifiedUploads: Array<(typeof data.uploads)[number]> = [];
      for (const { upload, result: { data: objectInfo, error } } of objectResults) {
        if (error || !objectInfo) return complaintErrors.invalidInput("Không tìm thấy tệp ảnh vừa tải lên.");
        const actualSize = objectInfo.size;
        const actualMime = objectInfo.contentType?.toLowerCase();
        if (
          actualSize === undefined || !Number.isSafeInteger(actualSize) ||
          actualSize <= 0 || actualSize > COMPLAINT_PHOTO_MAX_SIZE_BYTES ||
          actualSize !== upload.sizeBytes || actualMime !== upload.mimeType.toLowerCase()
        ) {
          return complaintErrors.invalidInput("Tệp ảnh không khớp kích thước hoặc định dạng đã khai báo.");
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
            // Optional preview failure.
          }
        }
        verifiedUploads.push({ ...upload, thumbnail, sizeBytes: actualSize });
      }

      const created = await tx.orderComplaintPhoto.createMany({
        data: verifiedUploads.map((upload) => ({
          complaintId: complaint.id,
          filePath: upload.path,
          fileSize: upload.sizeBytes,
          thumbnailPath: upload.thumbnail ? photoThumbnailPath(upload.path) : null,
          thumbnailSize: upload.thumbnail?.sizeBytes ?? null,
          mimeType: upload.mimeType,
          uploadedById: actor.id,
        })),
        skipDuplicates: true,
      });

      if (created.count === 0) {
        return { success: true as const, data: { addedCount: 0, version: complaint.version, rootOrderId: complaint.order.id, mutation: null } };
      }

      await tx.orderComplaint.update({
        where: { id: complaint.id },
        data: { version: { increment: 1 } },
      });

      const note = `Đã thêm ${created.count} ảnh khiếu nại.`;
      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.PHOTO_ADDED,
          fromStatus: complaint.status,
          toStatus: complaint.status,
          note,
          metadata: { count: created.count, paths: verifiedUploads.map((u) => u.path) },
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_UPDATED,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: complaint.status,
          complaintResolution: complaint.resolution,
          rootOrderId: complaint.order.id,
          rootOrderCode: complaint.order.orderCode,
          orderCreatorId: complaint.order.createdById,
          changeNote: note,
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      return {
        success: true as const,
        data: {
          addedCount: created.count,
          version: complaint.version + 1,
          rootOrderId: complaint.order.id,
          mutation: {
            orderId: complaint.order.id,
            orderCode: complaint.order.orderCode,
            createdById: complaint.order.createdById,
            logId: undefined,
            typeNotification: TypeNotification.COMPLAINT_ACTIVITY,
            recipients: batch.recipients,
            pushDeliveryIds: batch.pushDeliveryIds,
            version: complaint.version + 1,
          },
        },
      };
    }, { maxWait: 5_000, timeout: 15_000 });

    if (!committed.success) return committed;
    if (committed.data.mutation) publishCommittedOrderMutation(actor, committed.data.mutation);
    revalidatePath(`/orders/${committed.data.rootOrderId}`);
    revalidatePath(`/orders/${committed.data.rootOrderId}/complaints/${data.complaintId}`);
    return {
      success: true,
      data: { addedCount: committed.data.addedCount, version: committed.data.version },
      message: committed.data.addedCount > 0 ? `Đã thêm ${committed.data.addedCount} ảnh khiếu nại.` : "Ảnh đã được lưu trước đó.",
    };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return error.code === "UNAUTHENTICATED" ? complaintErrors.unauthenticated() : complaintErrors.forbidden();
    }
    logger.error("Failed to finalize complaint photos", {
      complaintId: data.complaintId,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return complaintErrors.operationFailed();
  }
}

export async function deleteComplaintPhotoCommand(
  input: unknown,
): Promise<ComplaintOperationResult<{ version: number }>> {
  const parsed = deleteComplaintPhotoSchema.safeParse(input);
  if (!parsed.success) return complaintErrors.invalidInput();
  const data = parsed.data;

  try {
    const actor = await requireActor();
    const committed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "order_complaints" WHERE id = ${data.complaintId} FOR UPDATE`;
      const complaint = await tx.orderComplaint.findUnique({
        where: { id: data.complaintId },
        include: {
          order: { select: { id: true, orderCode: true, createdById: true, deliveryPersonId: true } },
        },
      });
      if (!complaint) return complaintErrors.notFound();

      const auth = authorizeBusinessAction(actor, BUSINESS_ACTIONS.COMPLAINT.UPDATE, {
        createdById: complaint.order.createdById,
        deliveryPersonId: complaint.order.deliveryPersonId,
      });
      if (!auth.allowed) return complaintErrors.forbidden();
      if (!canUpdateComplaintContent(complaint.status)) {
        return complaintErrors.invalidTransition("Phiếu khiếu nại đã đóng, không thể xoá ảnh.");
      }

      const photo = await tx.orderComplaintPhoto.findFirst({
        where: { id: data.photoId, complaintId: complaint.id },
        select: { id: true, filePath: true, thumbnailPath: true },
      });
      if (!photo) return complaintErrors.notFound("Không tìm thấy ảnh khiếu nại.");

      await tx.orderComplaintPhoto.delete({ where: { id: photo.id } });
      await tx.orderComplaint.update({
        where: { id: complaint.id },
        data: { version: { increment: 1 } },
      });

      const note = "Đã xoá 1 ảnh khiếu nại.";
      await tx.orderComplaintLog.create({
        data: {
          complaintId: complaint.id,
          action: OrderComplaintLogAction.PHOTO_REMOVED,
          fromStatus: complaint.status,
          toStatus: complaint.status,
          note,
          metadata: { photoId: photo.id, filePath: photo.filePath },
          actorId: actor.id,
        },
      });

      const batch = await prepareOrderNotifications(tx, [
        buildComplaintNotificationEvent({
          eventCode: NOTIFICATION_EVENT_CODES.COMPLAINT_UPDATED,
          complaintId: complaint.id,
          complaintCode: complaint.code,
          complaintStatus: complaint.status,
          complaintResolution: complaint.resolution,
          rootOrderId: complaint.order.id,
          rootOrderCode: complaint.order.orderCode,
          orderCreatorId: complaint.order.createdById,
          changeNote: note,
          actor: { id: actor.id, name: actor.name },
        }),
      ]);

      return {
        success: true as const,
        data: {
          version: complaint.version + 1,
          rootOrderId: complaint.order.id,
          storagePaths: [photo.filePath, photo.thumbnailPath].filter((p): p is string => Boolean(p)),
          mutation: {
            orderId: complaint.order.id,
            orderCode: complaint.order.orderCode,
            createdById: complaint.order.createdById,
            logId: undefined,
            typeNotification: TypeNotification.COMPLAINT_ACTIVITY,
            recipients: batch.recipients,
            pushDeliveryIds: batch.pushDeliveryIds,
            version: complaint.version + 1,
          },
        },
      };
    });

    if (!committed.success) return committed;
    if (committed.data.storagePaths.length > 0) {
      await supabaseAdmin.storage.from("photos").remove(committed.data.storagePaths).catch(() => undefined);
    }
    publishCommittedOrderMutation(actor, committed.data.mutation);
    revalidatePath(`/orders/${committed.data.rootOrderId}`);
    revalidatePath(`/orders/${committed.data.rootOrderId}/complaints/${data.complaintId}`);
    return {
      success: true,
      data: { version: committed.data.version },
      message: "Đã xoá ảnh khiếu nại.",
    };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return error.code === "UNAUTHENTICATED" ? complaintErrors.unauthenticated() : complaintErrors.forbidden();
    }
    return complaintErrors.operationFailed();
  }
}
