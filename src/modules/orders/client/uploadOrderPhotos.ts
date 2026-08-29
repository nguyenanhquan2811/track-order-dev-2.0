"use client";

import type { PhotoType } from "@prisma/client";
import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import {
  discardUploadsCommand,
  finalizeUploadsCommand,
  issueUploadUrlsCommand,
} from "../actions";
import type { OrderActionResult } from "../actions";
import { OrderOperationError, orderErrors } from "../domain/types";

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
}: DirectUploadOptions): Promise<OrderActionResult<{ success: true; version: number }>> {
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
    const uploadResults = await Promise.allSettled(tickets.map(async (ticket, index) => {
      const file = files[index];
      const { error } = await supabase.storage.from("photos").uploadToSignedUrl(
        ticket.path,
        ticket.token,
        file,
        { contentType: file.type, upsert: false },
      );
      if (error) throw orderErrors.uploadFailed(file.name);
    }));

    cleanupInput = {
      orderId,
      uploads: tickets.map((ticket) => ({ path: ticket.path, photoType })),
    };
    const failedUpload = uploadResults.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failedUpload) {
      await cleanupBestEffort();
      const failure = failedUpload.reason instanceof OrderOperationError
        ? failedUpload.reason
        : orderErrors.uploadFailed();
      return { success: false, error: { code: failure.code, message: failure.message } };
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
    const failure = error instanceof OrderOperationError ? error : orderErrors.uploadFailed();
    return { success: false, error: { code: failure.code, message: failure.message } };
  }
}
