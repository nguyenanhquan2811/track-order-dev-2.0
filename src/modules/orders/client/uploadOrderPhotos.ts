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

  const cleanupBestEffort = async () => {
    if (!cleanupInput) return;
    try {
      await discardUploadsCommand(cleanupInput);
    } catch {
      // Cleanup is best-effort; preserve the original upload failure for the UI.
    }
  };

  try {
    const ticketResult = await issueUploadUrlsCommand(files.map((file) => ({
      orderId,
      photoType,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    })));
    if (!ticketResult.success) return ticketResult;
    const tickets = ticketResult.data;

    const supabase = getSupabaseBrowser();
    const uploadResults = await Promise.all(tickets.map(async (ticket, index) => {
      const file = files[index];
      const { error } = await supabase.storage.from("photos").uploadToSignedUrl(
        ticket.path,
        ticket.token,
        file,
        { contentType: file.type, upsert: false },
      );
      return error
        ? { success: false as const, error: orderErrors.uploadFailed(file.name) }
        : { success: true as const };
    }));

    cleanupInput = {
      orderId,
      uploads: tickets.map((ticket) => ({ path: ticket.path, photoType })),
    };
    const failedUpload = uploadResults.find((result) => !result.success);
    if (failedUpload) {
      await cleanupBestEffort();
      return { success: false, error: failedUpload.error };
    }

    const finalized = await finalizeUploadsCommand({
      orderId,
      version,
      submitPaymentForApproval,
      uploads: tickets.map((ticket, index) => ({
        path: ticket.path,
        photoType,
        mimeType: files[index].type,
        sizeBytes: files[index].size,
      })),
    });
    if (!finalized.success) await cleanupBestEffort();
    return finalized;
  } catch (error) {
    await cleanupBestEffort();
    const failure = isOrderOperationFailure(error) ? error : orderErrors.uploadFailed();
    return { success: false, error: { code: failure.code, message: failure.message } };
  }
}
