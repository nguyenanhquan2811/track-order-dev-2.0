"use client";

import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import { PHOTO_BROWSER_CACHE_SECONDS, PHOTO_THUMBNAIL_MAX_BYTES } from "@/modules/orders/photoPolicy";
import { compressImage, compressImages, uploadSignedFile } from "@/shared/utils/upload-photos-helper";
import { finalizeComplaintPhotos, issueComplaintPhotoUploadUrl } from "../actions";
import type { ComplaintOperationResult } from "../schema";

type AllowedComplaintMime = "image/jpeg" | "image/png" | "image/webp" | "image/heic";
type AllowedThumbMime = "image/jpeg" | "image/png" | "image/webp";

function resolveComplaintPhotoMime(file: File): AllowedComplaintMime {
  const lowerType = file.type.toLowerCase();
  if (lowerType === "image/jpeg" || lowerType === "image/png" || lowerType === "image/webp" || lowerType === "image/heic") {
    return lowerType;
  }
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "heic" || ext === "heif") return "image/heic";
  return "image/jpeg";
}

function isAllowedThumbMime(type: string): type is AllowedThumbMime {
  return type === "image/jpeg" || type === "image/png" || type === "image/webp";
}

/**
 * Nén tuần tự (bao gồm chuyển đổi HEIC -> JPEG trên trình duyệt), tạo thumbnail 320px
 * và tải trực tiếp lên Supabase Storage bằng signed URL do server cấp.
 */
export async function uploadComplaintPhotosDirect(
  complaintId: number,
  rawFiles: File[],
): Promise<ComplaintOperationResult<{ addedCount: number; version: number }>> {
  const selected = rawFiles.slice(0, 10);
  if (selected.length === 0) {
    return { success: true, data: { addedCount: 0, version: 0 } };
  }

  const preparedFiles = await compressImages(selected, 1280, 0.82);
  const thumbnails: Array<File | null> = [];
  for (const file of preparedFiles) {
    const thumb = await compressImage(file, 320, 0.6).catch(() => file);
    thumbnails.push(
      thumb !== file &&
        thumb.size < file.size &&
        thumb.size <= PHOTO_THUMBNAIL_MAX_BYTES &&
        isAllowedThumbMime(thumb.type)
        ? thumb
        : null,
    );
  }

  const { storage } = getSupabaseBrowser();
  const cacheControl = String(PHOTO_BROWSER_CACHE_SECONDS);
  const uploads: Array<{
    path: string;
    mimeType: AllowedComplaintMime;
    sizeBytes: number;
    thumbnail?: { mimeType: AllowedThumbMime; sizeBytes: number };
  }> = [];

  for (let i = 0; i < preparedFiles.length; i += 1) {
    const file = preparedFiles[i]!;
    const thumb = thumbnails[i] ?? null;
    const mimeType = resolveComplaintPhotoMime(file);
    const thumbMeta = thumb && isAllowedThumbMime(thumb.type)
      ? { mimeType: thumb.type, sizeBytes: thumb.size }
      : undefined;

    const ticket = await issueComplaintPhotoUploadUrl({
      complaintId,
      fileName: file.name,
      mimeType,
      sizeBytes: file.size,
      thumbnail: thumbMeta,
    });
    if (!ticket.success) return ticket;

    const mainUpload = await uploadSignedFile(
      storage,
      { bucket: "photos", path: ticket.data.path, token: ticket.data.token },
      file,
      cacheControl,
    );
    if (mainUpload.error) {
      return {
        success: false,
        error: { code: "UPLOAD_FAILED", message: `Không thể tải ảnh ${file.name}.` },
      };
    }

    let uploadedThumbMeta: typeof thumbMeta;
    if (ticket.data.thumbnail && thumb && thumbMeta) {
      const thumbUpload = await uploadSignedFile(
        storage,
        { bucket: "photos", path: ticket.data.thumbnail.path, token: ticket.data.thumbnail.token },
        thumb,
        cacheControl,
      ).catch(() => ({ error: new Error("THUMBNAIL_UPLOAD_FAILED") }));
      if (!thumbUpload.error) {
        uploadedThumbMeta = thumbMeta;
      }
    }

    uploads.push({
      path: ticket.data.path,
      mimeType,
      sizeBytes: file.size,
      ...(uploadedThumbMeta ? { thumbnail: uploadedThumbMeta } : {}),
    });
  }

  return finalizeComplaintPhotos({ complaintId, uploads });
}
