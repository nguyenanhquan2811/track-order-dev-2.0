"use client";

import type { PhotoType } from "@prisma/client";
import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import {
  discardUploadsCommand,
  finalizeUploadsCommand,
  issueUploadUrlCommand,
} from "../actions";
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
}: DirectUploadOptions) {
  const tickets = await Promise.all(files.map((file) => issueUploadUrlCommand({
    orderId,
    photoType,
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
  })));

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

  const cleanupInput = {
    orderId,
    uploads: tickets.map((ticket) => ({ path: ticket.path, photoType })),
  };
  const failedUpload = uploadResults.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failedUpload) {
    await discardUploadsCommand(cleanupInput).catch(() => undefined);
    throw failedUpload.reason instanceof OrderOperationError
      ? failedUpload.reason
      : orderErrors.uploadFailed();
  }

  try {
    return await finalizeUploadsCommand({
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
  } catch (error) {
    await discardUploadsCommand(cleanupInput).catch(() => undefined);
    throw error instanceof OrderOperationError ? error : orderErrors.uploadFailed();
  }
}
