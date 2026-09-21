"use client";

import type { PhotoType } from "@prisma/client";
import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import {
  discardUploadsCommand,
  finalizeUploadsCommand,
  issueUploadUrlsCommand,
} from "../actions";
import type { OrderActionResult } from "../types";
import { isOrderOperationFailure, orderErrors } from "../domain/types";
import { compressImage } from "@/shared/utils/imageCompression";
import { PHOTO_BROWSER_CACHE_SECONDS, PHOTO_THUMBNAIL_MAX_BYTES } from "../photoPolicy";

interface DirectUploadOptions {
  orderId: number;
  photoType: PhotoType;
  files: File[];
  submitPaymentForApproval?: boolean;
  version?: number;
}

export async function uploadOrderPhotosDirect({
  orderId,
  photoType,
  files,
  submitPaymentForApproval = false,
  version,
}: DirectUploadOptions): Promise<OrderActionResult<{ version: number }>> {
  let cleanupInput: { orderId: number; uploads: Array<{ path: string; photoType: PhotoType }> } | null = null;
  let finalizing = false;

  const cleanupBestEffort = async () => {
    if (!cleanupInput) return;
    try {
      await discardUploadsCommand(cleanupInput);
    } catch {
      // Cleanup is best-effort; preserve the original upload failure for the UI.
    }
  };

  try {
    // A failed browser conversion must not block an evidence upload.
    const thumbnails: Array<File | null> = [];
    // Decode one image at a time: several canvases/HEIC decoders can exhaust mobile RAM.
    for (const file of files) {
      const thumbnail = await compressImage(file, 320, 0.6).catch(() => file);
      thumbnails.push(thumbnail !== file && thumbnail.size < file.size &&
        thumbnail.size <= PHOTO_THUMBNAIL_MAX_BYTES &&
        ["image/jpeg", "image/png", "image/webp"].includes(thumbnail.type)
        ? thumbnail : null);
    }
    const thumbnailMeta = (index: number) => {
      const file = thumbnails[index];
      return file ? { mimeType: file.type, sizeBytes: file.size } : undefined;
    };
    const ticketResult = await issueUploadUrlsCommand(files.map((file, index) => ({
      orderId,
      photoType,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      thumbnail: thumbnailMeta(index),
    })));
    if (!ticketResult.success) return ticketResult;
    const tickets = ticketResult.data;
    if (tickets.length !== files.length) return { success: false, error: orderErrors.uploadServiceUnavailable() };
    cleanupInput = {
      orderId,
      uploads: tickets.map((ticket) => ({ path: ticket.path, photoType })),
    };

    const supabase = getSupabaseBrowser();
    const uploadOne = async (index: number) => {
      const ticket = tickets[index];
      const file = files[index];
      const { error } = await supabase.storage.from("photos").uploadToSignedUrl(
        ticket.path,
        ticket.token,
        file,
        { contentType: file.type, cacheControl: String(PHOTO_BROWSER_CACHE_SECONDS), upsert: false },
      );
      if (!error && ticket.thumbnail && thumbnails[index]) {
        const thumb = thumbnails[index];
        // An uncertain thumbnail response must not discard the main evidence.
        // Finalize checks whether the companion actually reached Storage.
        await supabase.storage.from("photos").uploadToSignedUrl(
          ticket.thumbnail.path, ticket.thumbnail.token, thumb,
          { contentType: thumb.type, cacheControl: String(PHOTO_BROWSER_CACHE_SECONDS), upsert: false },
        ).catch(() => undefined);
      }
      return error
        ? { success: false as const, error: orderErrors.uploadFailed(file.name) }
        : { success: true as const };
    };

    // At most two active uploads; wait for both to settle before cleanup.
    const uploadResults: PromiseSettledResult<Awaited<ReturnType<typeof uploadOne>>>[] = [];
    for (let start = 0; start < tickets.length; start += 2) {
      const batch = await Promise.allSettled(tickets.slice(start, start + 2).map((_, offset) => uploadOne(start + offset)));
      uploadResults.push(...batch);
      if (batch.some((result) => result.status === "rejected" || !result.value.success)) break;
    }

    const failedUpload = uploadResults.find((result) => result.status === "rejected" || !result.value.success);
    if (failedUpload) {
      await cleanupBestEffort();
      const error = failedUpload.status === "fulfilled" && !failedUpload.value.success
        ? failedUpload.value.error : orderErrors.uploadFailed();
      return { success: false, error };
    }

    finalizing = true;
    const finalized = await finalizeUploadsCommand({
      orderId,
      version,
      submitPaymentForApproval,
      uploads: tickets.map((ticket, index) => ({
        path: ticket.path,
        photoType,
        mimeType: files[index].type,
        sizeBytes: files[index].size,
        thumbnail: ticket.thumbnail ? thumbnailMeta(index) : undefined,
      })),
    });
    if (!finalized.success) await cleanupBestEffort();
    return finalized;
  } catch (error) {
    await cleanupBestEffort();
    if (finalizing) return { success: false, error: {
      code: "UPLOAD_CONFIRMATION_UNKNOWN",
      message: "Chưa nhận được xác nhận lưu ảnh. Hãy tải lại đơn để kiểm tra ảnh trước khi gửi lại.",
    } };
    const failure = isOrderOperationFailure(error) ? error : orderErrors.uploadFailed();
    return { success: false, error: { code: failure.code, message: failure.message } };
  }
}
