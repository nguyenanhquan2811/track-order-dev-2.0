import "server-only";
import { z } from "zod";
import { MAX_FILE_SIZE_BYTES, PHOTO_THUMBNAIL_MAX_BYTES } from "../../../photoPolicy";
import { orderErrors, orderResult, type OrderOperationResult } from "@/modules/orders/domain/types";

// Allowed MIME types for order photos
const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
] as const;

export { MAX_FILE_SIZE_BYTES } from "../../../photoPolicy";

// Schema xác thực metadata của upload
export const UploadMetaSchema = z.object({
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(ALLOWED_MIME_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_FILE_SIZE_BYTES, {
    message: `Ảnh không được vượt quá ${MAX_FILE_SIZE_BYTES / 1024 / 1024} MB.`,
  }),
  orderId: z.number().int().positive(),
  photoType: z.enum(['BEFORE_DELIVERY', 'AFTER_DELIVERY', 'RECEIPT', 'CONFIRM_RECEIPT_PAYMENT', 'WAREHOUSE_RECEIPT']),
  thumbnail: z.object({
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    sizeBytes: z.number().int().positive().max(PHOTO_THUMBNAIL_MAX_BYTES),
  }).optional(),
});

export type UploadMeta = z.infer<typeof UploadMetaSchema>;

/** Validate upload metadata server-side before issuing a signed URL */
export function validateUploadMeta(input: unknown): OrderOperationResult<UploadMeta> {
  const parsed = UploadMetaSchema.safeParse(input);
  return parsed.success
    ? orderResult.success(parsed.data, "Thông tin ảnh hợp lệ.")
    : orderResult.failure(orderErrors.invalidUpload());
}

/**
 * Sanitize a filename to prevent path traversal or special character injection.
 * Returns a safe filename.
 */
export function sanitizeFileName(fileName: string): string {
  // Remove path separators, null bytes, and keep only safe chars
  return fileName
    .replace(/[^a-zA-Z0-9._\-]/g, '_')
    .replace(/\.{2,}/g, '_')   // no ..
    .slice(0, 200);             // max length
}
