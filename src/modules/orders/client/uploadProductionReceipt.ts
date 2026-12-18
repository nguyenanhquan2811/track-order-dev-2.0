"use client";

import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import { compressImage, uploadSignedFile } from "@/shared/utils/upload-photos-helper";
import { finalizeProductionReceiptAction, issueProductionReceiptAction } from "../productionReceiptActions";
import { orderErrors, orderResult, type OrderOperationResult } from "../domain/types";
import { MAX_FILE_SIZE_BYTES, RECEIPT_MIME_TYPES } from "../photoPolicy";
import type { ReceiptKind, ReceiptProof, ReceiptSnapshot } from "../application/commands/production/receipt/input";

export type ReceiptUploadPhase = "issuing" | "uploading" | "verifying";
type ReceiptUploadResult = OrderOperationResult<ReceiptProof> & { pendingEvidenceId?: string };
const retryableVerification = new Set(["RECEIPT_VERIFY_RETRY", "RECEIPT_VERIFY_UNAVAILABLE", "RECEIPT_STORAGE_NOT_READY", "RECEIPT_DATABASE_NOT_READY"]);

async function verifyUpload(snapshot: ReceiptSnapshot, evidenceId: string, transferUnconfirmed = false): Promise<ReceiptUploadResult> {
  try {
    const result = await finalizeProductionReceiptAction({ ...snapshot, evidenceId });
    if (result.success) return result;
    if (result.error.code === "UPLOAD_NOT_FOUND" && transferUnconfirmed) return orderResult.failure(orderErrors.uploadFailed());
    return retryableVerification.has(result.error.code) ? { ...result, pendingEvidenceId: evidenceId } : result;
  } catch {
    return { ...orderResult.failure(orderErrors.receiptVerificationUnavailable()), pendingEvidenceId: evidenceId };
  }
}

export function retryProductionReceiptVerification(snapshot: ReceiptSnapshot, evidenceId: string) {
  return verifyUpload(snapshot, evidenceId);
}

/** Only a persisted VERIFIED proof may unlock the UI confirmation affordance. */
export async function uploadProductionReceipt(
  snapshot: ReceiptSnapshot,
  kind: ReceiptKind,
  file: File,
  onPhase?: (phase: ReceiptUploadPhase) => void,
): Promise<ReceiptUploadResult> {
  try {
    onPhase?.("issuing");
    if (!RECEIPT_MIME_TYPES.some((mimeType) => mimeType === file.type)) {
      return orderResult.failure(orderErrors.invalidUpload());
    }
    const uploadFile = file.size > MAX_FILE_SIZE_BYTES ? await compressImage(file, 1920) : file;
    if (uploadFile.size > MAX_FILE_SIZE_BYTES) {
      return orderResult.failure({ code: "RECEIPT_FILE_TOO_LARGE", message: "Ảnh vẫn vượt giới hạn 5 MiB sau khi nén. Vui lòng chọn ảnh nhỏ hơn." });
    }
    const issue = await issueProductionReceiptAction({ ...snapshot, kind, mimeType: uploadFile.type, sizeBytes: uploadFile.size });
    if (!issue.success) return issue;
    const { evidenceId } = issue.data;
    onPhase?.("uploading");
    // Even if the browser loses the upload acknowledgement, storage may have
    // accepted the file. Do not delete it; the server can still verify it.
    let transferUnconfirmed = false;
    try {
      const result = await uploadSignedFile(getSupabaseBrowser().storage, issue.data, uploadFile, "0");
      transferUnconfirmed = Boolean(result.error);
    } catch { transferUnconfirmed = true; }
    onPhase?.("verifying");
    return await verifyUpload(snapshot, evidenceId, transferUnconfirmed);
  } catch {
    return orderResult.failure(orderErrors.uploadServiceUnavailable());
  }
}
